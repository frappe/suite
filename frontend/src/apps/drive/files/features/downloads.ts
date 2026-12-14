import { api, client } from '@/api'
import type { DownloadGetOutput } from '@/apps/drive/client/generated'
import { nodeContentUrl } from '@/apps/drive/client/nodes'
import { documentCredentials } from '@/apps/drive/client/session'
import type { DriveNode } from '@/apps/drive/client/types'
import { toast, type ToastId } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { attachmentName } from '../internal/filename'
import { formatBytes } from '../internal/format'
import { MAX_BATCH_NODES } from './batches'
import { subject } from './changeToast'
import { isTransient, online, pause } from './network'

export type DriveDownload = DownloadGetOutput

export const DOWNLOAD_POLL_MS = 2000
const SLOW_POLL_MS = 5000
const SLOW_AFTER_MS = 60_000
const GIVE_UP_AFTER_MS = 75 * 60_000
const BACKOFF_MS = [2000, 4000, 8000, 15_000]

interface SettleOptions {
  onConnection?: (connected: boolean) => void
}

const ZIPPED_KINDS = new Set(['folder', 'link', 'document'])
const SETTLED_DOWNLOAD_TOAST_MS = 5000
const CONFLICT = 409

export async function downloadItems(
  rows: readonly (Pick<DriveNode, 'name' | 'title' | 'kind'> &
    Pick<Partial<DriveNode>, 'access'>)[],
): Promise<void> {
  const [only] = rows
  if (rows.length === 1 && only?.kind === 'document' && (await saveExport(only))) return
  if (rows.length === 1 && only && !ZIPPED_KINDS.has(only.kind)) {
    if (!only.access?.via_link) {
      window.location.assign(nodeContentUrl(only.name, { download: true }))
      return
    }
    try {
      const signed = await client.query(api.drive.nodes.contentUrl, {
        node: only.name,
        download: true,
      })
      window.location.assign(signed.url)
    } catch {
      toast.error(__('Could not download {0}', [only.title]))
    }
    return
  }
  if (rows.length > MAX_BATCH_NODES) {
    toast.error(__('Download up to {0} items at a time', [MAX_BATCH_NODES]))
    return
  }
  const name = subject(rows.map((row) => ({ node: row.name, title: row.title })))
  let waiting: ToastId | undefined
  const settle = (kind: 'success' | 'error', message: string, description?: string) =>
    toast[kind](
      message,
      waiting === undefined
        ? { description }
        : { id: waiting, description, duration: SETTLED_DOWNLOAD_TOAST_MS },
    )
  try {
    const asked = await client.mutation(
      api.drive.downloads.start,
      { nodes: rows.map((row) => row.name) },
      { silent: true },
    )
    const description =
      asked.delivery === 'Inbox'
        ? __('The download starts here when the zip is ready. You will also get a notification.')
        : __('The download starts here when the zip is ready')
    const showWaiting = (text: string) =>
      toast.loading(__('Preparing {0} for download', [name]), {
        id: asked.name,
        description: text,
      })
    if (asked.status === 'Preparing') {
      waiting = asked.name
      showWaiting(description)
    }
    const settled = await settledDownload(asked, {
      onConnection: (connected) =>
        showWaiting(connected ? description : __('Waiting for connection…')),
    })
    if (settled.url) {
      window.location.assign(settled.url)
      void markDownloadDelivered(settled)
      const size = settled.size !== null ? formatBytes(settled.size) : undefined
      if (waiting !== undefined) settle('success', __('Downloading {0}', [name]), size)
    } else settle('error', __('Could not download {0}', [name]), settled.error ?? undefined)
  } catch (error) {
    const reason =
      error instanceof TransportError && error.type !== 'NetworkError'
        ? __(error.message)
        : undefined
    settle('error', __('Could not download {0}', [name]), reason)
  }
}

async function saveExport(node: Pick<DriveNode, 'name' | 'title'>): Promise<boolean> {
  const response = await documentCredentials(node.name)
    .fetch(nodeContentUrl(node.name, { download: true }))
    .catch(() => null)
  if (response?.status === CONFLICT) return false
  if (!response?.ok) {
    toast.error(__('Could not download {0}', [node.title]))
    return true
  }
  const [blob, { saveAs }] = await Promise.all([response.blob(), import('file-saver')])
  saveAs(blob, attachmentName(response.headers.get('Content-Disposition')) ?? node.title)
  return true
}

export async function settledDownload(
  download: DriveDownload,
  options: SettleOptions = {},
): Promise<DriveDownload> {
  const stop = new AbortController()
  const forget = useSession().onLogout(() => stop.abort())
  try {
    return await pollPatiently(download, stop.signal, options)
  } finally {
    forget()
  }
}

async function pollPatiently(
  download: DriveDownload,
  signal: AbortSignal,
  { onConnection }: SettleOptions,
): Promise<DriveDownload> {
  const started = Date.now()
  let current = download
  let failures = 0
  let connected = true
  const setConnected = (value: boolean) => {
    if (value !== connected) onConnection?.(value)
    connected = value
  }
  while (current.status === 'Preparing') {
    const waited = Date.now() - started
    if (waited >= GIVE_UP_AFTER_MS)
      return { ...current, status: 'Failed', error: __('The zip took too long. Try again.') }
    const delay = failures
      ? BACKOFF_MS[Math.min(failures, BACKOFF_MS.length) - 1]!
      : waited < SLOW_AFTER_MS
        ? DOWNLOAD_POLL_MS
        : SLOW_POLL_MS
    await pause(delay, signal)
    if (!navigator.onLine) {
      setConnected(false)
      await online(signal)
    }
    try {
      current = await client.query(api.drive.downloads.get, { download: current.name }, { signal })
      setConnected(true)
      failures = 0
    } catch (cause) {
      if (signal.aborted || !isTransient(cause)) throw cause
      setConnected(false)
      failures += 1
    }
  }
  return current
}

async function markDownloadDelivered(download: DriveDownload): Promise<void> {
  if (download.delivery !== 'Inbox') return
  try {
    const unread = await client.query(api.drive.notifications.list, { unread: true, limit: 60 })
    const row = unread.rows.find(
      (notification) => 'download' in notification && notification.download.name === download.name,
    )
    if (!row) return
    await client.mutation(
      api.drive.notifications.markRead,
      { notifications: [row.name] },
      { silent: true },
    )
  } catch {}
}
