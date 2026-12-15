import type { Socket } from 'socket.io-client'
import {
  computed,
  inject,
  onScopeDispose,
  provide,
  ref,
  shallowRef,
  watch,
  type ComputedRef,
  type InjectionKey,
  type Ref,
} from 'vue'

import { api, client } from '@/api'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import type { RecordedContentShare } from '../../../../../suite/meet/types'
import type {
  ContentShareCurrentOutputContentShare,
  ContentShareStartNewInput,
} from '../client/generated'
import { isUnknownRecord } from '../types'
import type { GridLayout } from './useGridLayout'

export type ContentShare = ContentShareCurrentOutputContentShare
export type ShareRole = ContentShare['role']
export type NewDocumentType = ContentShareStartNewInput['content_doctype']

export const KEEP_ALIVE_MS = 30_000
export const RETRY_AFTER_MS = [1_000, 3_000, 9_000]
export const CONTENT_SHARE_EVENT = 'meeting:content_share'

export interface GuestProof {
  guest_id: string
  guest_session_token: string
}

type Timer = ReturnType<typeof globalThis.setTimeout>

export interface ContentShareOptions {
  meetingId: string
  socket: Socket | null
  grid: GridLayout
  localUserId: () => string | null
  canModerate: () => boolean
  isJoined: () => boolean
  guestProof: () => GuestProof | null
  setInterval?: typeof globalThis.setInterval
  clearInterval?: typeof globalThis.clearInterval
  setTimeout?: (run: () => void, ms: number) => Timer
  clearTimeout?: (timer: Timer) => void
}

export interface ContentShareController {
  readonly share: Readonly<Ref<ContentShare | null>>
  readonly isSharer: ComputedRef<boolean>
  readonly canStop: ComputedRef<boolean>
  readonly canShare: ComputedRef<boolean>
  readonly documentFocused: Readonly<Ref<boolean>>
  focusDocument(focused: boolean): void
  start(node: string, role: ShareRole, replace?: boolean): Promise<void>
  startNew(type: NewDocumentType, role: ShareRole, replace?: boolean): Promise<void>
  setRole(role: ShareRole): Promise<void>
  stop(): Promise<void>
  leave(): Promise<void>
}

const contentShareKey: InjectionKey<ContentShareController> = Symbol('meet-content-share')
const recordedShareKey: InjectionKey<Readonly<Ref<RecordedContentShare | null>>> = Symbol(
  'meet-recorded-content-share',
)

export const RECORDED_SHARE_TILE = 'recorded'

export function createContentShare(options: ContentShareOptions): ContentShareController {
  const schedule = options.setInterval ?? globalThis.setInterval
  const unschedule = options.clearInterval ?? globalThis.clearInterval
  const share = shallowRef<ContentShare | null>(null)
  const documentFocused = ref(false)
  const isSharer = computed(() => !!share.value && share.value.sharer === options.localUserId())
  const canStop = computed(() => isSharer.value || (!!share.value && options.canModerate()))
  const canShare = computed(() => options.isJoined() && !options.guestProof())
  const later =
    options.setTimeout ?? ((run: () => void, ms: number) => globalThis.setTimeout(run, ms))
  const cancelLater = options.clearTimeout ?? ((timer: Timer) => globalThis.clearTimeout(timer))
  let reading = 0
  let mutations = 0
  let retryRun = 0
  let retryTimer: Timer | undefined
  let disposed = false
  let keepAlive: ReturnType<typeof globalThis.setInterval> | undefined

  async function refresh() {
    const request = ++reading
    if (!options.isJoined()) {
      share.value = null
      return
    }
    const current = await client.mutation(
      api.meet.contentShares.current,
      { meeting_id: options.meetingId, ...options.guestProof() },
      { silent: true },
    )
    if (request === reading) share.value = current
  }

  function clearRetry() {
    if (retryTimer !== undefined) {
      cancelLater(retryTimer)
      retryTimer = undefined
    }
  }

  function refreshSoon(attempt = 0) {
    const run = ++retryRun
    clearRetry()
    void refresh().catch(() => {
      if (run !== retryRun || disposed) return
      const wait = RETRY_AFTER_MS[attempt]
      if (wait === undefined) return
      retryTimer = later(() => {
        retryTimer = undefined
        if (!disposed && run === retryRun) refreshSoon(attempt + 1)
      }, wait)
    })
  }

  function show(next: ContentShare) {
    reading += 1
    retryRun += 1
    clearRetry()
    share.value = next
  }

  function applyMutation(next: ContentShare, run: number, readAt: number) {
    const current = share.value
    if (
      run !== mutations ||
      readAt !== reading ||
      (current && next.name === current.name && next.version < current.version)
    ) {
      refreshSoon()
      return
    }
    show(next)
  }

  function onEvent(value: unknown) {
    if (!isUnknownRecord(value) || value.meeting_id !== options.meetingId) return
    const announced = isUnknownRecord(value.share) ? value.share : null
    if (!announced) {
      reading += 1
      retryRun += 1
      clearRetry()
      share.value = null
      return
    }
    if (announced.name !== share.value?.name || announced.version !== share.value?.version) {
      refreshSoon()
    }
  }

  async function start(node: string, role: ShareRole, replace = false) {
    const run = ++mutations
    const readAt = reading
    const next = await client.mutation(
      api.meet.contentShares.start,
      { meeting_id: options.meetingId, node, role, replace },
      { silent: true },
    )
    applyMutation(next, run, readAt)
  }

  async function startNew(type: NewDocumentType, role: ShareRole, replace = false) {
    const run = ++mutations
    const readAt = reading
    const next = await client.mutation(
      api.meet.contentShares.startNew,
      { meeting_id: options.meetingId, content_doctype: type, role, replace },
      { silent: true },
    )
    applyMutation(next, run, readAt)
  }

  async function setRole(role: ShareRole) {
    const current = share.value
    if (!current || current.role === role) return
    const run = ++mutations
    const readAt = reading
    const next = await client.mutation(api.meet.contentShares.setRole, {
      meeting_id: options.meetingId,
      share: current.name,
      role,
    })
    applyMutation(next, run, readAt)
  }

  async function stop() {
    const current = share.value
    if (!current) return
    const run = ++mutations
    const readAt = reading
    await client.mutation(api.meet.contentShares.stop, {
      meeting_id: options.meetingId,
      share: current.name,
    })
    if (run !== mutations || readAt !== reading) {
      refreshSoon()
      return
    }
    if (share.value?.name === current.name) {
      reading += 1
      retryRun += 1
      clearRetry()
      share.value = null
    }
  }

  async function keepSharing() {
    const current = share.value
    if (!current) return
    const kept = await client.mutation(
      api.meet.contentShares.keepAlive,
      { meeting_id: options.meetingId, share: current.name },
      { silent: true },
    )
    if (!kept) await refresh()
  }

  watch(options.isJoined, () => refreshSoon(), { immediate: true })

  watch(isSharer, (sharing) => {
    if (keepAlive !== undefined) unschedule(keepAlive)
    keepAlive = sharing
      ? schedule(() => void keepSharing().catch(() => {}), KEEP_ALIVE_MS)
      : undefined
    if (sharing) void keepSharing().catch(() => {})
  })

  watch(
    () => share.value?.name,
    (name, previous) => {
      documentFocused.value = false
      if (previous) options.grid.unpinTile('content', previous)
      if (name) options.grid.pinTile('content', name)
    },
  )

  watch(share, (next, before) => {
    const me = options.localUserId()
    if (next && next.name !== before?.name && next.sharer !== me) {
      toast.info(__('{0} is sharing {1}', [next.sharer_name, next.title]))
    } else if (!next && before && before.sharer !== me && options.isJoined()) {
      toast.info(__('{0} stopped sharing', [before.sharer_name]))
    }
  })

  function onReconnect() {
    refreshSoon()
  }

  let isUnloading = false
  function onUnload() {
    isUnloading = true
  }

  options.socket?.on(CONTENT_SHARE_EVENT, onEvent)
  options.socket?.on('connect', onReconnect)
  globalThis.addEventListener?.('pagehide', onUnload)

  async function leave() {
    if (isSharer.value) await stop().catch(() => {})
  }

  onScopeDispose(() => {
    disposed = true
    options.socket?.off(CONTENT_SHARE_EVENT, onEvent)
    options.socket?.off('connect', onReconnect)
    globalThis.removeEventListener?.('pagehide', onUnload)
    clearRetry()
    if (keepAlive !== undefined) unschedule(keepAlive)
    const current = share.value
    if (current) options.grid.unpinTile('content', current.name)
    if (current && isSharer.value && !isUnloading) void stop().catch(() => {})
  })

  function focusDocument(focused: boolean) {
    documentFocused.value = focused && !!share.value
  }

  return {
    share,
    isSharer,
    canStop,
    canShare,
    documentFocused,
    focusDocument,
    start,
    startNew,
    setRole,
    stop,
    leave,
  }
}

export function provideContentShare(options: ContentShareOptions): ContentShareController {
  const controller = createContentShare(options)
  provide(contentShareKey, controller)
  return controller
}

export function useContentShare(): ContentShareController | null {
  return inject(contentShareKey, null)
}

export function provideRecordedContentShare(share: Readonly<Ref<RecordedContentShare | null>>) {
  provide(recordedShareKey, share)
}

export function useRecordedContentShare(): Readonly<Ref<RecordedContentShare | null>> | null {
  return inject(recordedShareKey, null)
}
