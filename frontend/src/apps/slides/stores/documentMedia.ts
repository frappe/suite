import { watch } from 'vue'

import type { MediaHandle } from '@/apps/drive'

export type DocumentMedia = (id: string) => MediaHandle

const MEDIA_NODE_ID = /^[A-Za-z0-9_-]{1,140}$/

export const isMediaNodeId = (value: unknown): value is string =>
  typeof value === 'string' && MEDIA_NODE_ID.test(value)

let documentMedia: DocumentMedia | null = null

export const setDocumentMedia = (media: DocumentMedia) => {
  documentMedia = media
  return () => {
    if (documentMedia === media) documentMedia = null
  }
}

export const mediaNodeUrl = (id: string): string => {
  const handle = documentMedia?.(id)
  if (!handle || handle.status.value === 'refused') return ''
  return handle.src.value ?? ''
}

export function isMediaRefused(id: string) {
  return documentMedia?.(id).status.value === 'refused'
}

export function isMediaReady(id: string) {
  return documentMedia?.(id).status.value === 'ready'
}

export function isMediaUnanswered(id: string) {
  return documentMedia?.(id).status.value === 'unanswered'
}

export function onMediaStatusChange(ids: string[], changed: () => void) {
  const handles = ids.flatMap((id) => documentMedia?.(id) ?? [])
  return watch(() => handles.map((handle) => handle.status.value).join(), changed)
}

const SETTLE_TIMEOUT = 30_000

function isWaiting(handle: MediaHandle) {
  return handle.status.value === 'loading' || handle.status.value === 'unanswered'
}

function waitingIds(handles: MediaHandle[]) {
  return handles.flatMap((handle) => (isWaiting(handle) ? [handle.id] : []))
}

export async function mediaSettled(ids: string[], signal?: AbortSignal): Promise<string[]> {
  const handles = ids.flatMap((id) => documentMedia?.(id) ?? [])
  function isSettled() {
    return !handles.some(isWaiting)
  }

  if (signal?.aborted || isSettled()) {
    return waitingIds(handles)
  }

  await new Promise<void>((resolve) => {
    const stop = watch(isSettled, (isNowSettled) => {
      if (isNowSettled) {
        finish()
      }
    })
    const timer = setTimeout(finish, SETTLE_TIMEOUT)
    function finish() {
      stop()
      clearTimeout(timer)
      signal?.removeEventListener('abort', finish)
      resolve()
    }

    signal?.addEventListener('abort', finish, { once: true })
    for (const handle of handles.filter(isWaiting)) void handle.refresh()
  })

  return waitingIds(handles)
}
