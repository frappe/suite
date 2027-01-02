import { computed, reactive, shallowReactive, watch } from 'vue'

import { api, client, useUpload } from '@/api'
import { findChild } from '@/apps/drive/client/nodes'
import { readRootUsage } from '@/apps/drive/client/roots'
import { DRIVE_ROLES, hasRole, type DriveNode } from '@/apps/drive/client/types'
import {
  isProxyRefusal,
  isSessionGone,
  openUpload,
  probeUpload,
  sendDirect,
  type OpenUploadInput,
  type UploadSession,
} from '@/apps/drive/client/uploads'
import { readMaxFileSize } from '@/platform/boot'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError, type PlatformError } from '@/platform/transport'

import { formatBytes } from '../../internal/format'
import { isTransient, online, pause } from '../network'
import { sha256 } from './checksum'
import { createUploadRecords, type UploadRecord, type UploadRecords } from './records'
import {
  FolderReadError,
  type CapturedDrop,
  type FolderUpload,
  type PickedFile,
  type UploadSelection,
} from './sources'

export const PARALLEL_FILES = 3
export const DONE_MS = 3000

const expiredNote = () => __('The earlier upload expired. This file starts again.')
const directNote = () => __('This upload cannot continue where it stopped. It starts again.')
export const RETRY_FOR_MS = 5 * 60_000
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16_000, 30_000]
const CLOCK_SKEW_MS = 60_000
const READING_DELAY_MS = 300

const folderRefusedText = () => __('Its folder could not be created.')
const folderWaitingText = () => __('Its folder could not be created yet. Retry to try again.')

export type UploadState =
  | 'queued'
  | 'checking'
  | 'uploading'
  | 'reconnecting'
  | 'held'
  | 'done'
  | 'failed'
  | 'interrupted'
  | 'cancelled'
  | 'skipped'

export interface UploadEntry {
  readonly id: string
  title: string
  readonly size: number
  parent: string
  replaces: string | null
  state: UploadState
  sent: number
  error: string | null
  retryable: boolean
  note: string | null
  node: string | null
  offline: boolean
}

export interface UploadTarget {
  parent: string
  root: string
}

export function uploadTargetOf(
  node: Pick<DriveNode, 'name' | 'root' | 'kind' | 'state' | 'access'> | null | undefined,
): UploadTarget | null {
  if (!node || (node.kind !== 'folder' && node.kind !== 'root') || node.state !== 'Active')
    return null
  return hasRole(node, DRIVE_ROLES.upload) ? { parent: node.name, root: node.root } : null
}

export type CollisionChoice =
  | { action: 'replace' }
  | { action: 'keep-both' }
  | { action: 'rename'; title: string }
  | { action: 'skip' }

export interface UploadPrompts {
  collision(input: {
    title: string
    freeTitle: string
    canReplace: boolean
    batch: boolean
  }): Promise<CollisionChoice & { applyToAll: boolean }>
  folderCollision(input: { title: string; freeTitle: string }): Promise<'keep-both' | 'skip'>
  quota(input: {
    total: number
    free: number
    fitting: number
    count: number
  }): Promise<'fit' | 'cancel'>
  pickFile(input: { name: string }): Promise<File | null>
}

export interface UploadIndicator {
  fraction: number | null
  tone: 'running' | 'paused' | 'done'
  attention: boolean
  bytes: { sent: number; total: number } | null
}

interface Batch {
  size: number
  applied: (CollisionChoice & { applyToAll: boolean }) | null
}

interface Job {
  controller: AbortController
  signal: AbortSignal
  entry: UploadEntry
  file: File | null
  handle?: FileSystemFileHandle
  fileName: string
  lastModified: number
  session: UploadSession | null
  resumed: boolean
  directSent: boolean
  staleRecord: string | null
  batch: Batch
  run: number
  createdAt: number
  saving: Promise<void>
  retries: { since: number; offlineMs: number; count: number } | null
  finishLost: boolean
  checksum: string | null
  canRead: boolean
  folder: PendingFolder | null
}

interface PendingFolder {
  readonly title: string
  readonly above: PendingFolder | string
  outcome: FolderOutcome | null
  creating: FolderCreation | null
  unsure: string | null
}

interface FolderCreation {
  readonly controller: AbortController
  readonly done: Promise<FolderOutcome>
  waiters: number
}

type FolderOutcome =
  | { kind: 'created'; node: string }
  | { kind: 'skipped' }
  | { kind: 'refused'; message: string }

export interface UploadQueueOptions {
  records?: UploadRecords
  now?: () => number
  parallel?: number
  maxFileSize?: () => number | null
  backoff?: (count: number) => number
}

const ACTIVE: readonly UploadState[] = ['queued', 'checking', 'uploading', 'reconnecting', 'held']

export function isActive(entry: UploadEntry): boolean {
  return ACTIVE.includes(entry.state)
}

export function canCancel(entry: UploadEntry): boolean {
  return isActive(entry) && !isFinishing(entry)
}

export function canRetry(entry: UploadEntry): boolean {
  if (entry.state === 'held' || entry.state === 'cancelled') return true
  return entry.state === 'failed' && entry.retryable
}

export function isInRetryAll(entry: UploadEntry): boolean {
  return entry.state !== 'cancelled' && canRetry(entry)
}

export function reconnectingStatus(entry: UploadEntry): string {
  return entry.offline ? __('Waiting for connection…') : __('Connection lost. Retrying…')
}

export function createUploadQueue(options: UploadQueueOptions = {}) {
  const records = options.records ?? createUploadRecords({ now: options.now })
  const now = options.now ?? Date.now
  const parallel = options.parallel ?? PARALLEL_FILES
  const maxFileSize = options.maxFileSize ?? readMaxFileSize
  const backoff = options.backoff ?? jitteredBackoff
  const jobs = shallowReactive(new Map<string, Job>())
  interface UploadQueueState {
    halted: string | null
    preparing: number
    folders: { created: number; total: number }
    reading: { found: number } | null
    seen: boolean
    trackerOpen: boolean
    trackerMounted: boolean
    showDone: boolean
  }
  const state = reactive<UploadQueueState>({
    halted: null,
    preparing: 0,
    folders: { created: 0, total: 0 },
    reading: null,
    seen: true,
    trackerOpen: false,
    trackerMounted: false,
    showDone: false,
  })
  let prompts: UploadPrompts | null = null
  let promptTail: Promise<unknown> = Promise.resolve()
  const running = new Set<Job>()
  let nextId = 0
  let run = 0
  let doneTimer: ReturnType<typeof setTimeout> | null = null
  let restored: Promise<void> | null = null
  let lifetime = new AbortController()
  let clearing: Promise<void> = Promise.resolve()

  const entries = computed(() => [...jobs.values()].map((job) => job.entry))
  const active = computed(() => entries.value.filter(isActive))

  const indicator = computed<UploadIndicator | null>(() => {
    const attention =
      !state.seen &&
      entries.value.some((entry) => entry.state === 'failed' || entry.state === 'interrupted')
    if (active.value.length || state.preparing || state.reading) {
      const counted = [...jobs.values()].filter(
        (job) => job.run === run && (isActive(job.entry) || job.entry.state === 'done'),
      )
      const total = counted.reduce((sum, job) => sum + job.entry.size, 0)
      const sent = counted.reduce(
        (sum, job) => sum + (job.entry.state === 'done' ? job.entry.size : job.entry.sent),
        0,
      )
      return {
        fraction: total ? sent / total : 0,
        tone: state.halted || isStalled(active.value) ? 'paused' : 'running',
        attention,
        bytes: { sent, total },
      }
    }
    if (state.showDone) return { fraction: 1, tone: 'done', attention, bytes: null }
    return attention ? { fraction: null, tone: 'running', attention, bytes: null } : null
  })

  const hasUnsavedWork = computed(
    () => active.value.length > 0 || state.preparing > 0 || !!state.reading,
  )

  watch(
    hasUnsavedWork,
    (warn) => {
      if (warn) window.addEventListener('beforeunload', warnBeforeLeaving)
      else window.removeEventListener('beforeunload', warnBeforeLeaving)
    },
    { flush: 'sync' },
  )

  watch(
    () => active.value.length + state.preparing,
    (count, previous) => {
      if (count || !previous) return
      const finished = [...jobs.values()].some(
        (job) => job.run === run && job.entry.state === 'done',
      )
      run += 1
      if (!finished) return
      state.showDone = true
      if (doneTimer) clearTimeout(doneTimer)
      doneTimer = setTimeout(() => {
        state.showDone = false
      }, DONE_MS)
    },
  )

  function setPrompts(next: UploadPrompts | null) {
    prompts = next
  }

  function ask<T>(question: (prompts: UploadPrompts) => Promise<T>): Promise<T> {
    const signal = lifetime.signal
    const answer = promptTail.then(async () => {
      signal.throwIfAborted()
      if (!prompts) throw new Error('No upload prompts are mounted')
      const result = await question(prompts)
      signal.throwIfAborted()
      return result
    })
    promptTail = answer.catch(() => undefined)
    return answer
  }

  function addJob(
    picked: PickedFile,
    parent: string,
    batch: Batch,
    replaces: string | null = null,
    title = picked.file.name,
  ): Job {
    const entry: UploadEntry = reactive<UploadEntry>({
      id: `upload-${nextId++}`,
      title,
      size: picked.file.size,
      parent,
      replaces,
      state: 'queued',
      sent: 0,
      error: null,
      retryable: true,
      note: null,
      node: null,
      offline: false,
    })
    const job: Job = {
      ...control(),
      entry,
      file: picked.file,
      handle: picked.handle,
      fileName: picked.file.name,
      lastModified: picked.file.lastModified,
      session: null,
      resumed: false,
      directSent: false,
      staleRecord: null,
      batch,
      run,
      createdAt: now(),
      ...freshJob(),
    }
    jobs.set(entry.id, job)
    return job
  }

  function failedRow(title: string, parent: string, message: string) {
    fail(addJob({ file: new File([], title) }, parent, { size: 1, applied: null }), message, false)
  }

  function control(): Pick<Job, 'controller' | 'signal'> {
    const controller = new AbortController()
    lifetime.signal.addEventListener('abort', () => controller.abort(), {
      once: true,
      signal: controller.signal,
    })
    return { controller, signal: controller.signal }
  }

  async function uploadFiles(picked: readonly PickedFile[], target: UploadTarget): Promise<void> {
    const signal = lifetime.signal
    const fitting = await preflight(
      picked.map((item) => item.file.size),
      target.root,
      signal,
    )
    if (!fitting || signal.aborted) return
    const batch: Batch = { size: fitting.length, applied: null }
    for (const index of fitting) addJob(picked[index]!, target.parent, batch)
    reveal()
    pump()
  }

  async function uploadFolders(
    folders: readonly FolderUpload[],
    target: UploadTarget,
  ): Promise<void> {
    const signal = lifetime.signal
    const sizes = folders.flatMap((folder) => folder.files.map((item) => item.file.size))
    const fitting = await preflight(sizes, target.root, signal)
    if (!fitting || signal.aborted) return
    const keep = new Set(fitting)
    let index = 0
    const trimmed = folders.map((folder) => ({
      ...folder,
      files: folder.files.filter(() => keep.has(index++)),
    }))
    const batch: Batch = { size: fitting.length, applied: null }
    state.preparing += 1
    state.folders.total += trimmed.reduce((sum, folder) => sum + 1 + folder.folders.length, 0)
    reveal()
    try {
      for (const folder of trimmed) await createTree(folder, target.parent, batch, signal)
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      if (!signal.aborted) state.preparing -= 1
      if (!state.preparing) state.folders = { created: 0, total: 0 }
    }
    pump()
  }

  async function readFolders(
    drop: Pick<CapturedDrop, 'folders' | 'read'>,
    target: UploadTarget,
  ): Promise<UploadSelection | null> {
    const signal = lifetime.signal
    const reading = reactive({ found: 0 })
    const shown = setTimeout(() => {
      state.reading = reading
      reveal()
    }, READING_DELAY_MS)
    try {
      return await drop.read(() => {
        reading.found += 1
      })
    } catch (error) {
      if (signal.aborted) return null
      const folder = error instanceof FolderReadError ? error.folder : (drop.folders[0] ?? '')
      failedRow(folder, target.parent, __('Could not read “{0}”.', [folder]))
      reveal()
      return null
    } finally {
      clearTimeout(shown)
      if (state.reading === reading) state.reading = null
    }
  }

  async function createTree(
    folder: FolderUpload,
    parent: string,
    batch: Batch,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()
    const top: PendingFolder = pendingFolder(folder.title, parent)
    const pending = new Map<string, PendingFolder>([['', top]])
    for (const path of folder.folders) {
      const at = path.lastIndexOf('/')
      const above = folderAt(pending, at < 0 ? '' : path.slice(0, at))
      pending.set(path, pendingFolder(path.slice(at + 1), above))
    }
    for (const each of pending.values()) {
      if (!(await settleFolderEarly(each, signal))) break
      state.folders.created += 1
    }
    if (top.outcome?.kind === 'skipped') return
    if (top.outcome?.kind === 'refused') {
      failedRow(folder.title, parent, top.outcome.message)
      return
    }
    for (const item of folder.files) {
      const into = folderAt(pending, item.folder)
      const job = addJob({ file: item.file }, parent, batch)
      if (into.outcome) {
        applyFolderOutcome(job, into.outcome)
      } else {
        job.folder = into
        fail(job, folderWaitingText())
      }
    }
    pump()
  }

  async function settleFolderEarly(folder: PendingFolder, signal: AbortSignal): Promise<boolean> {
    try {
      await ensureFolder(folder, signal)
      return true
    } catch (cause) {
      signal.throwIfAborted()
      if (isTransient(cause)) return false
      throw cause
    }
  }

  function pendingFolder(title: string, above: PendingFolder | string): PendingFolder {
    return { title, above, outcome: null, creating: null, unsure: null }
  }

  function ensureFolder(folder: PendingFolder, signal: AbortSignal): Promise<FolderOutcome> {
    if (folder.outcome) return Promise.resolve(folder.outcome)
    if (signal.aborted) return Promise.reject(signal.reason)
    if (!folder.creating || folder.creating.controller.signal.aborted)
      folder.creating = startCreation(folder)
    const creation = folder.creating
    creation.waiters += 1
    return new Promise((resolve, reject) => {
      const leave = () => {
        creation.waiters -= 1
        if (!creation.waiters) creation.controller.abort()
        reject(signal.reason)
      }
      signal.addEventListener('abort', leave, { once: true })
      const settle = () => signal.removeEventListener('abort', leave)
      void creation.done.then(resolve, reject).finally(settle)
    })
  }

  function startCreation(folder: PendingFolder): FolderCreation {
    const { controller, signal } = control()
    const done = createIn(folder, signal).then((outcome) => (folder.outcome = outcome))
    const creation: FolderCreation = { controller, done, waiters: 0 }
    const release = () => {
      if (folder.creating === creation) folder.creating = null
    }
    void done.then(release, release)
    return creation
  }

  async function createIn(folder: PendingFolder, signal: AbortSignal): Promise<FolderOutcome> {
    if (typeof folder.above === 'string') return createTopFolder(folder, folder.above, signal)
    const above = await ensureFolder(folder.above, signal)
    return above.kind === 'created' ? createSubfolder(folder, above.node, signal) : above
  }

  function applyFolderOutcome(job: Job, outcome: FolderOutcome): boolean {
    job.folder = null
    if (outcome.kind === 'created') {
      job.entry.parent = outcome.node
      return true
    }
    if (outcome.kind === 'skipped') job.entry.state = 'skipped'
    else fail(job, folderRefusedText(), false)
    return false
  }

  async function createTopFolder(
    folder: PendingFolder,
    parent: string,
    signal: AbortSignal,
  ): Promise<FolderOutcome> {
    let next = folder.unsure ?? folder.title
    while (true) {
      signal.throwIfAborted()
      const created = await createFolder(folder, parent, next, signal)
      signal.throwIfAborted()
      if (!('error' in created)) return { kind: 'created', node: created.name }
      if (created.error.type === 'DriveConflict' && folder.unsure === next) {
        const existing = await adoptExisting(parent, next, signal)
        if (existing) return existing
      }
      const freeTitle = created.error.free_title
      if (created.error.type !== 'DriveConflict' || typeof freeTitle !== 'string')
        return { kind: 'refused', message: created.error.message }
      const choice = await ask((p) => p.folderCollision({ title: next, freeTitle }))
      if (choice === 'skip') return { kind: 'skipped' }
      next = freeTitle
    }
  }

  async function createSubfolder(
    folder: PendingFolder,
    parent: string,
    signal: AbortSignal,
  ): Promise<FolderOutcome> {
    const created = await createFolder(folder, parent, folder.title, signal)
    signal.throwIfAborted()
    if (!('error' in created)) return { kind: 'created', node: created.name }
    if (created.error.type === 'DriveConflict') {
      const existing = await adoptExisting(parent, folder.title, signal)
      if (existing) return existing
    }
    return { kind: 'refused', message: created.error.message }
  }

  async function adoptExisting(
    parent: string,
    title: string,
    signal: AbortSignal,
  ): Promise<FolderOutcome | null> {
    const existing = await findChild(parent, title, signal).catch((cause: unknown) => {
      if (signal.aborted || isTransient(cause)) throw cause
      return null
    })
    signal.throwIfAborted()
    return existing?.kind === 'folder' ? { kind: 'created', node: existing.name } : null
  }

  async function createFolder(
    folder: PendingFolder,
    parent: string,
    title: string,
    signal: AbortSignal,
  ): Promise<DriveNode | { error: PlatformError }> {
    const retries = { since: now(), count: 0 }
    while (true) {
      try {
        return await client.mutation(
          api.drive.nodes.createFolder,
          { parent_node: parent, title, kind: 'folder' },
          { signal, silent: true },
        )
      } catch (cause) {
        if (signal.aborted || mayHaveCreated(cause)) folder.unsure = title
        if (signal.aborted) throw cause
        if (!isTransient(cause)) return { error: platformError(cause) }
        if (now() - retries.since >= RETRY_FOR_MS) throw cause
        await pause(cause.retryAfterMs ?? backoff(retries.count++), signal, { wake: true })
      }
    }
  }

  function replaceFile(
    target: { node: string; parent: string; title: string },
    picked: PickedFile,
  ): UploadEntry {
    const job = addJob(picked, target.parent, { size: 1, applied: null }, target.node, target.title)
    pump()
    return job.entry
  }

  async function preflight(
    sizes: readonly number[],
    root: string,
    signal: AbortSignal,
  ): Promise<number[] | null> {
    await clearing
    if (signal.aborted) return null
    const all = sizes.map((_size, index) => index)
    const total = sizes.reduce((sum, size) => sum + size, 0)
    const usage = await readRootUsage(root).catch(() => null)
    if (signal.aborted) return null
    if (!usage?.effective_quota) return all
    const free = Math.max(usage.effective_quota - usage.used_bytes, 0)
    if (total <= free) return all
    let room = free
    const fitting = all.filter((index) => {
      if (sizes[index]! > room) return false
      room -= sizes[index]!
      return true
    })
    const choice = await ask((p) =>
      p.quota({ total, free, fitting: fitting.length, count: sizes.length }),
    ).catch((error) => {
      if (!signal.aborted) throw error
      return 'cancel' as const
    })
    return choice === 'fit' && fitting.length ? fitting : null
  }

  function pump() {
    if (state.halted) return
    for (const job of jobs.values()) {
      if (running.size >= parallel) return
      if (job.entry.state !== 'queued' || running.has(job)) continue
      if (job.signal.aborted) Object.assign(job, control())
      running.add(job)
      void execute(job).finally(() => {
        running.delete(job)
        pump()
      })
    }
  }

  async function execute(job: Job) {
    try {
      await clearing
      if (job.folder && !(await placeInFolder(job, job.folder))) return
      while (true) {
        try {
          job.signal.throwIfAborted()
          if (job.session && !(await continueSession(job))) return
          if (!job.session && !(await open(job))) return
          job.signal.throwIfAborted()
          return await transfer(job)
        } catch (cause) {
          if (!(await reconnect(job, cause))) throw cause
        }
      }
    } catch (cause) {
      fail(job, failureText(cause))
    }
  }

  async function placeInFolder(job: Job, folder: PendingFolder): Promise<boolean> {
    try {
      const outcome = await ensureFolder(folder, job.signal)
      job.signal.throwIfAborted()
      return applyFolderOutcome(job, outcome)
    } catch (cause) {
      if (job.signal.aborted || !isTransient(cause)) throw cause
      fail(job, folderWaitingText())
      return false
    }
  }

  async function reconnect(job: Job, cause: unknown): Promise<boolean> {
    if (job.signal.aborted || !isTransient(cause)) return false
    const { entry } = job
    const retries = (job.retries ??= { since: now(), offlineMs: 0, count: 0 })
    if (job.session && entry.sent === entry.size) job.finishLost = true
    entry.state = 'reconnecting'
    if (!navigator.onLine) {
      const offlineAt = now()
      entry.offline = true
      await online(job.signal).finally(() => {
        entry.offline = false
      })
      retries.offlineMs += now() - offlineAt
    } else {
      if (now() - retries.since - retries.offlineMs >= RETRY_FOR_MS) return false
      await pause(cause.retryAfterMs ?? backoff(retries.count++), job.signal, { wake: true })
    }
    entry.state = 'uploading'
    return true
  }

  async function continueSession(job: Job): Promise<boolean> {
    const session = job.session!
    if (session.mode === 'direct') {
      if (!job.directSent) restart(job, directNote())
      return true
    }
    try {
      job.entry.sent = await probeUpload(session.upload_id, job.entry.parent, job.signal)
      return true
    } catch (cause) {
      const error = platformError(cause)
      if (isTransient(cause)) throw cause
      if (!isSessionGone(error)) {
        fail(job, error.message)
        return false
      }
      if (job.finishLost) {
        await confirmArrival(job)
        return false
      }
      restart(job, expiredNote())
      return true
    }
  }

  async function confirmArrival(job: Job) {
    const { entry } = job
    const node = await (
      entry.replaces
        ? client.query(api.drive.nodes.get, { node: entry.replaces }, { signal: job.signal })
        : findChild(entry.parent, entry.title, job.signal)
    ).catch(() => null)
    job.signal.throwIfAborted()
    const changed = Date.parse(node?.modified ?? '') >= job.createdAt - CLOCK_SKEW_MS
    if (node && node.size === entry.size && changed) return complete(job, node)
    fail(job, __('Could not confirm the upload. Check the folder before you retry.'))
  }

  function restart(job: Job, note: string) {
    if (job.session) job.staleRecord = job.session.upload_id
    job.session = null
    job.resumed = false
    job.directSent = false
    job.entry.sent = 0
    job.entry.note = note
  }

  async function open(job: Job): Promise<boolean> {
    const { entry, file } = job
    const limit = maxFileSize()
    if (limit !== null && entry.size > limit) {
      fail(job, tooLargeMessage(limit, entry.size), false)
      return false
    }
    while (true) {
      try {
        job.signal.throwIfAborted()
        const input: OpenUploadInput = {
          parent_node: entry.parent,
          filename: entry.title,
          size: entry.size,
        }
        if (file?.type) input.mime = file.type
        if (entry.replaces) input.replaces = entry.replaces
        job.session = await openUpload(input, job.signal)
        job.signal.throwIfAborted()
        entry.sent = 0
        if (job.staleRecord) await records.remove(job.staleRecord)
        job.staleRecord = null
        await persist(job)
        return true
      } catch (cause) {
        if (await settleRefusal(job, cause)) continue
        return false
      }
    }
  }

  async function transfer(job: Job) {
    const { entry } = job
    if (!job.file || !job.session) return
    if (job.session.mode === 'direct') return transferDirect(job, job.file, job.session)
    if (job.resumed && !job.checksum) {
      entry.state = 'checking'
      job.checksum = await sha256(job.file)
    }
    entry.error = null
    while (true) {
      job.signal.throwIfAborted()
      entry.state = 'uploading'
      const upload = useUpload(api.drive.uploads.transfer, { silent: true })
      const cancel = () => upload.cancel()
      job.signal.addEventListener('abort', cancel, { once: true })
      const stop = watch(
        () => upload.progress,
        (progress) => {
          const sent = Math.round(((progress ?? 0) / 100) * entry.size)
          if (sent <= entry.sent) return
          job.retries = null
          entry.sent = sent
          void persist(job)
        },
      )
      try {
        const input: Parameters<typeof upload.run>[0] = {
          parent_node: entry.parent,
          filename: entry.title,
          file: job.file,
          start: { session: job.session, offset: entry.sent },
        }
        if (entry.replaces) input.replaces = entry.replaces
        if (job.resumed && job.checksum) input.checksum = job.checksum
        const node = await upload.run(input)
        return complete(job, node)
      } catch (cause) {
        if (!(await settleRefusal(job, cause))) return
      } finally {
        job.signal.removeEventListener('abort', cancel)
        stop()
      }
    }
  }

  async function transferDirect(
    job: Job,
    file: File,
    session: Extract<UploadSession, { mode: 'direct' }>,
  ) {
    const { entry } = job
    entry.state = 'uploading'
    entry.error = null
    if (!job.directSent) {
      job.signal.throwIfAborted()
      await sendDirect(
        session,
        file,
        (sent) => {
          if (sent > entry.sent) job.retries = null
          entry.sent = sent
        },
        job.signal,
      )
      job.signal.throwIfAborted()
      job.directSent = true
      entry.sent = entry.size
      await persist(job)
    }
    while (true) {
      try {
        job.signal.throwIfAborted()
        entry.state = 'uploading'
        const node = await client.mutation(
          api.drive.uploads.finish,
          {
            upload_id: session.upload_id,
            node: entry.parent,
            ...(entry.replaces
              ? { replaces: entry.replaces }
              : { parent_node: entry.parent, title: entry.title }),
          },
          { signal: job.signal, silent: true },
        )
        return complete(job, node)
      } catch (cause) {
        if (!(await settleRefusal(job, cause))) return
      }
    }
  }

  async function complete(job: Job, node: Pick<DriveNode, 'name'>) {
    if (job.signal.aborted) return
    job.entry.state = 'done'
    job.entry.sent = job.entry.size
    job.entry.note = null
    job.entry.node = node.name
    if (job.session) await records.remove(job.session.upload_id)
  }

  async function settleRefusal(job: Job, cause: unknown): Promise<boolean> {
    if (job.signal.aborted) return false
    if (isTransient(cause)) throw cause
    const error = platformError(cause)
    const { entry } = job
    if (error.type === 'DriveFileTooLarge') {
      fail(job, error.message, false)
      return false
    }
    if (error.type === 'DriveOverQuota') {
      entry.state = 'held'
      entry.error = error.message
      state.halted = error.message
      return false
    }
    if (job.finishLost && isSessionGone(error)) {
      await confirmArrival(job)
      return false
    }
    const freeTitle = error.free_title
    if (error.type !== 'DriveConflict' || typeof freeTitle !== 'string') {
      fail(job, failureText(cause))
      return false
    }
    const choice = await resolveCollision(job, freeTitle)
    if (choice.action === 'skip') {
      entry.state = 'skipped'
      if (job.session) await records.remove(job.session.upload_id)
      return false
    }
    if (choice.action === 'keep-both') entry.title = freeTitle
    if (choice.action === 'rename') entry.title = choice.title
    if (choice.action === 'replace') entry.replaces = choice.node ?? null
    await persist(job)
    return true
  }

  function resolveCollision(
    job: Job,
    freeTitle: string,
  ): Promise<CollisionChoice & { node?: string }> {
    const { entry, batch } = job
    return ask(async (p) => {
      job.signal.throwIfAborted()
      const existing = await findChild(entry.parent, entry.title).catch(() => null)
      job.signal.throwIfAborted()
      const canReplace =
        !!existing && existing.kind === 'file' && hasRole(existing, DRIVE_ROLES.edit)
      const remembered = batch.applied
      const choice =
        remembered && (remembered.action !== 'replace' || canReplace)
          ? remembered
          : await p.collision({ title: entry.title, freeTitle, canReplace, batch: batch.size > 1 })
      if (choice.applyToAll && choice.action !== 'rename') batch.applied = choice
      if (choice.action === 'replace') {
        return existing && canReplace
          ? { action: 'replace', node: existing.name }
          : { action: 'skip' }
      }
      return choice
    })
  }

  function fail(job: Job, message: string, retryable = true) {
    if (job.signal.aborted) return
    job.entry.state = 'failed'
    job.entry.error = message
    job.entry.retryable = retryable && !!job.file
    if (!(state.trackerOpen && state.trackerMounted)) state.seen = false
  }

  async function persist(job: Job) {
    if (!job.session || job.signal.aborted) return
    const record: Omit<UploadRecord, 'owner'> = {
      upload_id: job.session.upload_id,
      mode: job.session.mode,
      parent: job.entry.parent,
      name: job.fileName,
      title: job.entry.title,
      size: job.entry.size,
      lastModified: job.lastModified,
      bytesSent: job.entry.sent,
      createdAt: job.createdAt,
      touchedAt: now(),
    }
    if (job.handle) record.handle = job.handle
    if (job.entry.replaces) record.replaces = job.entry.replaces
    job.saving = records.save(record).catch(() => undefined)
    await job.saving
  }

  function cancel(id: string) {
    stop(id)
    releaseHalt()
  }

  function cancelAll() {
    for (const entry of active.value) stop(entry.id)
    releaseHalt()
  }

  function stop(id: string) {
    const job = jobs.get(id)
    if (!job || !canCancel(job.entry)) return
    job.controller.abort()
    job.entry.state = 'cancelled'
    job.entry.error = null
    job.entry.offline = false
    const session = job.session
    if (session) void job.saving.then(() => records.remove(session.upload_id))
  }

  function releaseHalt() {
    if (!state.halted || entries.value.some((entry) => entry.state === 'held')) return
    state.halted = null
    pump()
  }

  function retry(id: string) {
    const job = jobs.get(id)
    if (!job?.file || !canRetry(job.entry)) return
    state.halted = null
    requeue(job)
    pump()
  }

  function retryAll() {
    state.halted = null
    for (const job of jobs.values()) {
      if (job.file && isInRetryAll(job.entry)) requeue(job)
    }
    pump()
  }

  function requeue(job: Job) {
    job.entry.state = 'queued'
    job.entry.error = null
    job.run = run
    job.retries = null
  }

  async function resume(id: string) {
    const job = jobs.get(id)
    if (!job || job.entry.state !== 'interrupted') return
    job.entry.error = null
    const picking = job.handle ? null : pickAgain(job)
    try {
      let file = picking ? null : await readHandle(job.handle)
      if (job.signal.aborted) return
      if (!file) {
        const picked = await (picking ?? ask(() => pickAgain(job)))
        if (!picked || job.signal.aborted) return
        if (!isSameFile(job, picked)) {
          addJob({ file: picked }, job.entry.parent, { size: 1, applied: null })
          reveal()
          pump()
          return
        }
        file = picked
      }
      continueWith(job, file)
    } catch (error) {
      if (!job.signal.aborted) job.entry.error = platformError(error).message
    }
  }

  function pickAgain(job: Job): Promise<File | null> {
    if (!prompts) return Promise.reject(new Error('No upload prompts are mounted'))
    return prompts.pickFile({ name: job.fileName })
  }

  async function resumeAll(pickFiles: () => Promise<readonly File[]>) {
    const waiting = [...jobs.values()].filter((job) => job.entry.state === 'interrupted')
    const picking = waiting.filter((job) => !job.canRead)
    const picked = picking.length ? pickFiles() : Promise.resolve([])
    for (const job of waiting) if (job.canRead) void resume(job.entry.id)
    try {
      for (const file of await picked) {
        const job = picking.find(
          (candidate) => candidate.entry.state === 'interrupted' && isSameFile(candidate, file),
        )
        if (job) continueWith(job, file)
      }
    } catch (error) {
      for (const job of picking) job.entry.error = platformError(error).message
    }
  }

  function continueWith(job: Job, file: File) {
    job.file = file
    requeue(job)
    pump()
  }

  function restore(): Promise<void> {
    const signal = lifetime.signal
    restored ??= (async () => {
      await clearing
      if (signal.aborted) return
      const found = await records.load().catch((): UploadRecord[] => [])
      if (signal.aborted) return
      for (const record of found) {
        if (
          [...jobs.values()].some(
            (job) => (job.session?.upload_id ?? job.staleRecord) === record.upload_id,
          )
        )
          continue
        const entry: UploadEntry = reactive<UploadEntry>({
          id: `upload-${nextId++}`,
          title: record.title ?? record.name,
          size: record.size,
          parent: record.parent,
          replaces: record.replaces ?? null,
          state: 'interrupted',
          sent: record.mode === 'direct' ? 0 : record.bytesSent,
          error: null,
          retryable: true,
          note: record.mode === 'direct' ? directNote() : null,
          node: null,
          offline: false,
        })
        const direct = record.mode === 'direct'
        const canRead = await hasReadPermission(record.handle)
        if (signal.aborted) return
        jobs.set(entry.id, {
          ...control(),
          entry,
          file: null,
          handle: record.handle,
          fileName: record.name,
          lastModified: record.lastModified,
          session: direct ? null : { upload_id: record.upload_id, mode: 'chunked' },
          resumed: !direct,
          directSent: false,
          staleRecord: direct ? record.upload_id : null,
          batch: { size: 1, applied: null },
          run,
          createdAt: record.createdAt,
          ...freshJob(),
          canRead,
        })
      }
      if (!found.length) return
      state.seen = false
      state.trackerOpen = true
    })()
    return restored
  }

  async function dismiss(id: string) {
    const job = jobs.get(id)
    if (!job || (isActive(job.entry) && job.entry.state !== 'held')) return
    jobs.delete(id)
    releaseHalt()
    if (job.session && job.entry.state !== 'done') await records.remove(job.session.upload_id)
  }

  function clearFinished() {
    for (const [id, job] of jobs) {
      if (['done', 'skipped', 'cancelled'].includes(job.entry.state)) jobs.delete(id)
    }
  }

  function reveal() {
    state.trackerOpen = true
  }

  function openTracker() {
    state.trackerOpen = true
    state.seen = true
  }

  async function forget() {
    lifetime.abort()
    lifetime = new AbortController()
    promptTail = Promise.resolve()
    running.clear()
    jobs.clear()
    state.preparing = 0
    state.folders = { created: 0, total: 0 }
    state.reading = null
    state.halted = null
    state.seen = true
    state.trackerOpen = false
    state.showDone = false
    restored = null
    clearing = records.clear().catch(() => undefined)
    await clearing
  }

  function closeTracker() {
    state.trackerOpen = false
    clearFinished()
  }

  return {
    entries,
    state: state,
    indicator,
    setPrompts,
    uploadFiles,
    uploadFolders,
    readFolders,
    replaceFile,
    cancel,
    cancelAll,
    retry,
    retryAll,
    resume,
    resumeAll,
    restore,
    dismiss,
    openTracker,
    closeTracker,
    forget,
    markSeen: () => {
      state.seen = true
    },
    setTrackerMounted: (mounted: boolean) => {
      state.trackerMounted = mounted
    },
  }
}

export type UploadQueue = ReturnType<typeof createUploadQueue>

async function readHandle(handle: FileSystemFileHandle | undefined): Promise<File | null> {
  if (!handle) return null
  try {
    const permissioned: PermissionHandle = handle
    const options = { mode: 'read' as const }
    let permission = (await permissioned.queryPermission?.(options)) ?? 'granted'
    if (permission !== 'granted')
      permission = (await permissioned.requestPermission?.(options)) ?? 'denied'
    return permission === 'granted' ? await handle.getFile() : null
  } catch {
    return null
  }
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
  requestPermission?: (options: { mode: 'read' }) => Promise<PermissionState>
}

function tooLargeMessage(limit: number, size: number): string {
  return __('Files can be up to {0}. This one is {1}.', [
    formatBytes(limit),
    formatBytes(size, { roundUp: true }),
  ])
}

function isStalled(active: readonly UploadEntry[]): boolean {
  return (
    active.some((entry) => entry.state === 'reconnecting') &&
    !active.some((entry) => entry.state === 'uploading' || entry.state === 'checking')
  )
}

export function isFinishing(entry: UploadEntry): boolean {
  return entry.state === 'uploading' && entry.size > 0 && entry.sent === entry.size
}

function failureText(cause: unknown): string {
  if (isTransient(cause) && cause.status === 0)
    return __('Connection lost. Check your connection and retry.')
  if (isProxyRefusal(cause)) return __('The server refused this upload.')
  return platformError(cause).message
}

function jitteredBackoff(count: number): number {
  const base = BACKOFF_MS[Math.min(count, BACKOFF_MS.length - 1)]!
  return base * (0.8 + Math.random() * 0.4)
}

function folderAt(pending: ReadonlyMap<string, PendingFolder>, path: string): PendingFolder {
  const found = pending.get(path)
  if (!found) throw new Error(`Folder upload refers to “${path}” before listing it`)
  return found
}

function mayHaveCreated(cause: unknown): boolean {
  return isTransient(cause) && (cause.status === 0 || cause.status >= 500)
}

function freshJob(): Pick<
  Job,
  'saving' | 'retries' | 'finishLost' | 'checksum' | 'canRead' | 'folder'
> {
  return {
    saving: Promise.resolve(),
    retries: null,
    finishLost: false,
    checksum: null,
    canRead: false,
    folder: null,
  }
}

function isSameFile(job: Job, file: File): boolean {
  return (
    file.name === job.fileName &&
    file.size === job.entry.size &&
    file.lastModified === job.lastModified
  )
}

async function hasReadPermission(handle: PermissionHandle | undefined): Promise<boolean> {
  if (!handle) return false
  const permission = await handle.queryPermission?.({ mode: 'read' }).catch(() => 'denied' as const)
  return permission === 'granted'
}

function warnBeforeLeaving(event: BeforeUnloadEvent) {
  event.preventDefault()
  event.returnValue = ''
}

function platformError(cause: unknown): PlatformError {
  if (cause instanceof TransportError)
    return { ...cause.details, type: cause.type, message: cause.message, status: cause.status }
  return {
    type: 'RequestError',
    message: cause instanceof Error ? cause.message : 'The upload failed.',
    status: 0,
  }
}

let queue: UploadQueue | null = null

export function uploadQueue(): UploadQueue {
  if (!queue) {
    const created = createUploadQueue()
    const session = useSession()
    session.onLogout(() => created.forget())
    watch(
      () => session.user.value?.id ?? null,
      () => {
        void created.forget()
      },
      { flush: 'sync' },
    )
    queue = created
  }
  void queue.restore()
  return queue
}
