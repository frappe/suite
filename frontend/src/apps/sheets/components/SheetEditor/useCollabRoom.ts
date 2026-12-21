import { toast } from 'frappe-ui'
import { computed, shallowRef } from 'vue'

import type { api, OutputOf } from '@/api'
import { type CollabSession, type LostAccess } from '@/platform/collab'
import { GUEST_USER } from '@/platform/collab/colours'
import { fullName } from '@/platform/collab/names'
import { useSession } from '@/platform/session'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

import type { RemoteChange } from '../../collab/glue'
import { notConvertedBanner, notUpgradedBanner, upgradingBanner } from '../../collab/messages'
import { openSheetSync } from '../../collab/open-sync'
import type { RestoreNotice } from '../../collab/restore'
import type { Selection } from '../../collab/selection'
import type { OpenedSync, SheetSync, SyncStatus } from '../../collab/sheet-sync'
import type { TypedInputs } from '../../collab/typed-inputs'
import type { WorkbookClient, WorkerPort } from '../../core/client'
import { dateOrderIn } from '../../core/date-order'
import type { SheetCell } from '../../engine/types'
import type { GlueStores } from '../../sync/editor/glueStores'
import { showFailure } from './feedback'

export type SheetConversion = OutputOf<typeof api.sheets.documents.conversion>

export interface CollabRoomOptions {
  session: CollabSession
  getStores: () => GlueStores
  getSelection: () => Selection | null
  onRemote: (change: RemoteChange) => void
  onReopen: () => void
  onStillPreparing?: () => void
  readConversion: () => Promise<SheetConversion>
  startEngine: (port: WorkerPort) => Promise<WorkbookClient>
  open?: typeof openSheetSync
  maxRetryMs?: number
  commitSoonMs?: number
}

const FIRST_RETRY_MS = 500
const RETRY_GROWTH = 1.5
const MAX_RETRY_MS = 5000
const COMMIT_SOON_MS = 2000

export function useCollabRoom({
  session,
  getStores,
  getSelection,
  onRemote,
  onReopen,
  onStillPreparing,
  readConversion,
  startEngine,
  open = openSheetSync,
  maxRetryMs = MAX_RETRY_MS,
  commitSoonMs = COMMIT_SOON_MS,
}: CollabRoomOptions) {
  const sync = shallowRef<SheetSync | null>(null)
  const status = shallowRef<SyncStatus | null>(null)
  const conversion = shallowRef<SheetConversion | null>(null)
  const failedImport = shallowRef<{ source: string | null } | null>(null)
  const preparing = shallowRef(false)
  const canUndo = shallowRef(false)
  const canRedo = shallowRef(false)
  const presenceTick = shallowRef(0)
  const isDayFirst = shallowRef(false)
  const refused = shallowRef<{ cells: SheetCell[] } | null>(null)
  const holds = shallowRef(0)
  const suiteSession = useSession()
  const me = suiteSession.user.value?.id ?? GUEST_USER
  let stopListening: (() => void) | null = null
  let closed = false
  let stopWaiting = () => {}
  let retry: ReturnType<typeof setTimeout> | undefined
  let waits = 0
  let commitSoon: ReturnType<typeof setTimeout> | null = null
  let commitThisTask: Promise<void> | null = null
  let localDepth = 0
  let opening: Promise<unknown> | null = null

  function openRoom(client: WorkbookClient): Promise<OpenedSync['state']> {
    const run = openNow(client)
    opening = run.catch(() => {})
    return run
  }

  async function openNow(client: WorkbookClient): Promise<OpenedSync['state']> {
    const newSheetOrder = dateOrderIn(userTimeZone(suiteSession))
    waits = 0
    const opened = await open({
      session,
      client,
      stores: getStores(),
      getSelection,
      newSheetOrder,
      startEngine,
      keepWaiting,
    })
    if (conversion.value) conversion.value = null
    preparing.value = false
    if (opened.state !== 'live') {
      if (opened.state === 'unconverted') {
        conversion.value = { state: 'pending' }
        void waitForConversion()
      }
      return opened.state
    }
    if (closed) {
      await opened.sync.close()
      return 'disabled'
    }
    attach(opened.sync)
    return 'live'
  }

  async function keepWaiting(): Promise<boolean> {
    preparing.value = true
    onStillPreparing?.()
    await new Promise<void>((resolve) => {
      stopWaiting = resolve
      retry = setTimeout(resolve, retryAfter(waits++))
    })
    return !closed
  }

  function retryAfter(attempt: number): number {
    return Math.min(maxRetryMs, Math.round(FIRST_RETRY_MS * RETRY_GROWTH ** attempt))
  }

  async function waitForConversion(attempt = 0) {
    const answer = await readConversion().catch(() => null)
    if (closed) return
    if (answer?.state === 'converted') return onReopen()
    if (answer) conversion.value = answer
    if (answer?.state !== 'refused')
      retry = setTimeout(() => void waitForConversion(attempt + 1), retryAfter(attempt))
  }

  function attach(s: SheetSync) {
    sync.value = s
    status.value = s.status
    let isNoticeShown = false
    const readDateOrder = () => (isDayFirst.value = s.isDayFirst)
    const readUndo = () => {
      canUndo.value = s.canUndo
      canRedo.value = s.canRedo
    }
    readDateOrder()
    readUndo()
    stopListening = s.listen({
      status() {
        const now = s.status
        status.value = now
        if (now.undoneChange && !isNoticeShown) {
          isNoticeShown = true
          toast.warning(now.undoneChange)
        }
        if (now.shouldReopen) onReopen()
      },
      remote(change) {
        onRemote(change)
        presenceTick.value++
      },
      people: () => presenceTick.value++,
      undo: readUndo,
      dateOrder: readDateOrder,
      refused: (cells) => (refused.value = { cells }),
    })
  }

  const isLive = computed(() => sync.value !== null)

  function dispatch(cmd: unknown) {
    const s = sync.value
    if (!s) return
    s.dispatch(cmd)
    if (localDepth || isHeld()) return
    commitSoon ??= setTimeout(() => void commit(), commitSoonMs)
  }

  const server = () => sync.value?.server ?? null

  function cancelCommitSoon() {
    if (commitSoon) clearTimeout(commitSoon)
    commitSoon = null
  }

  const isHeld = () => holds.value > 0 && !!sync.value?.splitsLargeChanges && !closed

  function commit(): Promise<void> {
    if (!isHeld()) return commitNow()
    cancelCommitSoon()
    return Promise.resolve()
  }

  function commitNow(): Promise<void> {
    if (!sync.value) return Promise.resolve()
    cancelCommitSoon()
    commitThisTask ??= Promise.resolve().then(() => {
      commitThisTask = null
      const s = sync.value
      return s?.commit().catch((e) => showFailure(__("Couldn't save your last change"), e))
    })
    return commitThisTask
  }

  async function holdCommits<T>(run: () => Promise<T>): Promise<T> {
    if (!holds.value) await commit()
    holds.value++
    try {
      return await run()
    } finally {
      try {
        if (holds.value === 1) await commitNow()
      } finally {
        holds.value--
      }
    }
  }

  function showPivot(id: string, table: readonly unknown[][], write: () => void) {
    const s = sync.value
    if (!s) return write()
    localDepth++
    try {
      s.showPivot(id, table, write)
    } finally {
      localDepth--
    }
  }

  async function step(which: 'undo' | 'redo') {
    const result = await sync.value?.[which]()
    if (!result) return null
    if (result.refused === 'edited') toast.info(__("Can't undo: someone else edited it"))
    if (result.refused === 'partial')
      toast.info(__("Some cells weren't undone: someone else edited them"))
    return result
  }

  const saveState = computed(() => {
    const now = status.value?.saveState ?? null
    return holds.value && now !== 'failed' ? 'saving' : now
  })
  const canArrange = computed(() => status.value?.canArrange ?? true)
  const hasUnsent = () => !!status.value?.hasUnsent
  const editingState = computed(() => {
    if (preparing.value || conversion.value || failedImport.value) return 'closed'
    return status.value?.editingState ?? 'editing'
  })
  const banner = computed(() => {
    if (failedImport.value) return notConvertedBanner(failedImport.value.source)
    if (conversion.value?.state === 'refused')
      return notUpgradedBanner(conversion.value.outcome ?? null, conversion.value.reason ?? null)
    if (conversion.value) return upgradingBanner()
    return status.value?.banner ?? null
  })

  const presence = computed(() => {
    void presenceTick.value
    const person = (user: string) => ({ fullName: fullName(user) })
    return sync.value?.people(me, person) ?? { users: [], cursors: new Map(), followers: 0 }
  })
  const users = computed(() => presence.value.users)
  const cursors = computed(() => presence.value.cursors)
  const followers = computed(() => presence.value.followers)

  function shareSelection(sel: Selection | null) {
    sync.value?.shareSelection(sel)
  }

  function shareTyping() {
    sync.value?.shareTyping()
  }

  function shareView(view: Selection | null) {
    sync.value?.shareView(view)
  }

  function shareFollowing(pid: number | null) {
    sync.value?.shareFollowing(pid)
  }

  function followSelection(): Selection | null {
    const was = getSelection()
    const now = sync.value?.sharedSelection()
    if (!now || !was || now.sheet !== was.sheet) return null
    const same = now.r0 === was.r0 && now.c0 === was.c0 && now.r1 === was.r1 && now.c1 === was.c1
    return same ? null : now
  }

  async function restore(seq: number, bytes: () => Promise<Uint8Array>): Promise<RestoreNotice> {
    const s = sync.value
    if (!s) return { isRestored: false, message: __('The version was not restored') }
    await commit()
    return s.restore(seq, bytes)
  }

  function setDayFirst(next: boolean) {
    sync.value?.setDayFirst(next)
  }

  function typedInputs(name: string): TypedInputs | null {
    return sync.value?.typedInputs(name) ?? null
  }

  async function docState(): Promise<Uint8Array | null> {
    return (await sync.value?.docState()) ?? null
  }

  async function flush() {
    const s = sync.value
    if (!s) return
    await commit()
    await s.flush()
  }

  async function loseAccess(lost: LostAccess) {
    await commit()
    await sync.value?.loseAccess(lost)
  }
  async function regainAccess(mayEdit: () => boolean) {
    await sync.value?.regainAccess(mayEdit)
  }

  function showFailedImport(source: string | null) {
    failedImport.value = { source }
  }

  async function close() {
    closed = true
    clearTimeout(retry)
    stopWaiting()
    if (sync.value) await commit()
    cancelCommitSoon()
    await opening
    stopListening?.()
    stopListening = null
    const s = sync.value
    sync.value = null
    await s?.close()
  }

  return {
    open: openRoom,
    isLive,
    isDayFirst,
    setDayFirst,
    conversion,
    preparing,
    showFailedImport,
    dispatch,
    server,
    commit,
    refused,
    holdCommits,
    showPivot,
    undo: () => step('undo'),
    redo: () => step('redo'),
    canUndo,
    canRedo,
    status,
    saveState,
    hasUnsent,
    editingState,
    canArrange,
    banner,
    users,
    cursors,
    shareSelection,
    shareTyping,
    followers,
    shareView,
    shareFollowing,
    followSelection,
    restore,
    typedInputs,
    docState,
    flush,
    loseAccess,
    regainAccess,
    close,
  }
}
