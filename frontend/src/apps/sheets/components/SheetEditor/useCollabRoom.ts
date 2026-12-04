import { toast } from 'frappe-ui'
import { computed, shallowRef } from 'vue'
import * as Y from 'yjs'

import type { api, OutputOf } from '@/api'
import { type CollabSession, type LostAccess, type RoomStatus } from '@/platform/collab'
import { GUEST_USER } from '@/platform/collab/colours'
import { fullName } from '@/platform/collab/names'
import { useSession } from '@/platform/session'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'

import {
  bannerFor,
  editingStateOf,
  hasUnsentWork,
  notUpgradedBanner,
  saveStateOf,
  undoneChangeNotice,
  upgradingBanner,
} from '../../collab/messages'
import { readPresence, sendSelection } from '../../collab/presence'
import { restoreVersion, type RestoreNotice } from '../../collab/restore'
import { openSheetRoom, type SheetRoom } from '../../collab/room'
import { isDocDayFirst, roots, setDateOrder } from '../../collab/schema'
import {
  selectionFromIds,
  selectionToIds,
  type SavedSelection,
  type Selection,
} from '../../collab/selection'
import type { GlueStores } from '../../collab/stores'
import { typedInputs, type TypedInputs } from '../../collab/typed-inputs'
import { createUndo, type Undo } from '../../collab/undo'
import type { WorkbookClient } from '../../core/client'
import { dateOrderIn } from '../../core/date-order'

type RemoteChange = Parameters<Parameters<SheetRoom['glue']['onRemote']>[0]>[0]
export type SheetConversion = OutputOf<typeof api.sheets.documents.conversion>

export interface CollabRoomOptions {
  session: CollabSession
  getStores: () => GlueStores
  getSelection: () => Selection | null
  onRemote: (change: RemoteChange) => void
  onReopen: () => void
  readConversion: () => Promise<SheetConversion>
  open?: typeof openSheetRoom
  retryMs?: number
  commitSoonMs?: number
}

const CONVERSION_RETRY_MS = 5000
const COMMIT_SOON_MS = 2000

export function useCollabRoom({
  session,
  getStores,
  getSelection,
  onRemote,
  onReopen,
  readConversion,
  open = openSheetRoom,
  retryMs = CONVERSION_RETRY_MS,
  commitSoonMs = COMMIT_SOON_MS,
}: CollabRoomOptions) {
  const sheet = shallowRef<SheetRoom | null>(null)
  const status = shallowRef<RoomStatus | null>(null)
  const conversion = shallowRef<SheetConversion | null>(null)
  const canUndo = shallowRef(false)
  const canRedo = shallowRef(false)
  const presenceTick = shallowRef(0)
  const isDayFirst = shallowRef(false)
  const suiteSession = useSession()
  const me = suiteSession.user.value?.id ?? GUEST_USER
  let undo: Undo | null = null
  let offs: (() => void)[] = []
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let commitSoon: ReturnType<typeof setTimeout> | null = null
  let commitThisTask: Promise<void> | null = null
  let localDepth = 0
  let opening: Promise<unknown> | null = null

  function openRoom(client: WorkbookClient): Promise<'live' | 'disabled' | 'unconverted'> {
    const run = openNow(client)
    opening = run.catch(() => {})
    return run
  }

  async function openNow(client: WorkbookClient): Promise<'live' | 'disabled' | 'unconverted'> {
    const newSheetOrder = dateOrderIn(userTimeZone(suiteSession))
    const opened = await open({ session, client, stores: getStores(), newSheetOrder })
    if (opened.state !== 'live') {
      if (opened.state === 'unconverted') {
        conversion.value = { state: 'pending' }
        void waitForConversion()
      }
      return opened.state
    }
    if (closed) {
      await opened.sheet.close()
      return 'disabled'
    }
    attach(opened.sheet)
    return 'live'
  }

  async function waitForConversion() {
    const answer = await readConversion().catch(() => null)
    if (closed) return
    if (answer?.state === 'converted') return onReopen()
    if (answer) conversion.value = answer
    if (answer?.state !== 'refused') retry = setTimeout(() => void waitForConversion(), retryMs)
  }

  function attach(s: SheetRoom) {
    sheet.value = s
    const { room, glue, doc } = s
    status.value = room.status
    const { meta } = roots(doc)
    const readDateOrder = () => (isDayFirst.value = isDocDayFirst(doc))
    readDateOrder()
    meta.observe(readDateOrder)
    offs.push(() => meta.unobserve(readDateOrder))
    let isNoticeShown = false
    offs.push(
      room.onChange(() => {
        status.value = room.status
        const st = room.status
        const notice = undoneChangeNotice(st)
        if (notice && !isNoticeShown) {
          isNoticeShown = true
          toast.warning(notice)
        }
        if (st.isReopenNeeded && (notice || !st.unsentCount || st.isKeptOnDevice)) onReopen()
      }),
    )
    offs.push(
      glue.onRemote((change) => {
        onRemote(change)
        presenceTick.value++
      }),
    )
    if (room.presence) offs.push(room.presence.onChange(() => presenceTick.value++))
    undo = createUndo({ doc, glue, getSelection })
    const flags = () => {
      canUndo.value = !!undo?.canUndo()
      canRedo.value = !!undo?.canRedo()
    }
    offs.push(undo.onChange(flags))
    flags()
  }

  const isLive = computed(() => sheet.value !== null)

  function dispatch(cmd: unknown) {
    const s = sheet.value
    if (!s) return
    s.glue.dispatch(cmd)
    if (localDepth) return
    commitSoon ??= setTimeout(() => void commit(), commitSoonMs)
  }

  function cancelCommitSoon() {
    if (commitSoon) clearTimeout(commitSoon)
    commitSoon = null
  }

  function commit(): Promise<void> {
    if (!sheet.value) return Promise.resolve()
    cancelCommitSoon()
    commitThisTask ??= Promise.resolve().then(() => {
      commitThisTask = null
      const s = sheet.value
      return s?.glue.commit().catch((e) => console.error('[sheets] collab commit failed', e))
    })
    return commitThisTask
  }

  function localOnly<T>(fn: () => T): T {
    const s = sheet.value
    if (!s) return fn()
    localDepth++
    try {
      return s.glue.localOnly(fn)
    } finally {
      localDepth--
    }
  }

  async function step(which: 'undo' | 'redo') {
    if (!undo) return null
    const result = await (which === 'undo' ? undo.undo() : undo.redo())
    if (result.refused === 'edited') toast.info(__("Can't undo: someone else edited it"))
    if (result.refused === 'partial')
      toast.info(__("Some cells weren't undone: someone else edited them"))
    return result
  }

  const saveState = computed(() => (status.value ? saveStateOf(status.value) : null))
  const hasUnsent = () => !!status.value && hasUnsentWork(status.value)
  const editingState = computed(() => {
    if (conversion.value) return 'closed'
    return status.value ? editingStateOf(status.value) : 'editing'
  })
  const banner = computed(() => {
    if (conversion.value?.state === 'refused')
      return notUpgradedBanner(conversion.value.outcome ?? null, conversion.value.reason ?? null)
    if (conversion.value) return upgradingBanner()
    return status.value ? bannerFor(status.value) : null
  })

  const presence = computed(() => {
    void presenceTick.value
    const s = sheet.value
    if (!s?.room.presence) return { users: [], cursors: new Map() }
    return readPresence(s.room.presence, s.doc, me, (user) => ({ fullName: fullName(user) }))
  })
  const users = computed(() => presence.value.users)
  const cursors = computed(() => presence.value.cursors)

  let selIds: SavedSelection | null = null

  function shareSelection(sel: Selection | null) {
    const s = sheet.value
    if (!s) return
    selIds = selectionToIds(s.doc, sel)
    if (s.room.presence) sendSelection(s.room.presence, s.doc, sel)
  }

  function followSelection(): Selection | null {
    const s = sheet.value
    const was = getSelection()
    const now = s && selectionFromIds(s.doc, selIds)
    if (!now || !was || now.sheet !== was.sheet) return null
    const same = now.r0 === was.r0 && now.c0 === was.c0 && now.r1 === was.r1 && now.c1 === was.c1
    return same ? null : now
  }

  async function restore(seq: number, bytes: Uint8Array): Promise<RestoreNotice> {
    const s = sheet.value
    if (!s) return { isRestored: false, message: __('The version was not restored') }
    await commit()
    await s.glue.settled()
    return restoreVersion(s.room, seq, bytes)
  }

  function setDayFirst(next: boolean) {
    const s = sheet.value
    if (s) setDateOrder(s.doc, next ? 'dmy' : 'mdy', s.glue.localOrigin)
  }

  function typedInputsOf(name: string): TypedInputs | null {
    const s = sheet.value
    return s && typedInputs(s.doc, name)
  }

  function docState(): Uint8Array | null {
    const s = sheet.value
    return s ? Y.encodeStateAsUpdate(s.doc) : null
  }

  async function flush() {
    const s = sheet.value
    if (!s) return
    await commit()
    await s.glue.settled()
    await s.room.flush()
  }

  async function loseAccess(lost: LostAccess) {
    await commit()
    await sheet.value?.room.loseAccess(lost)
  }
  async function regainAccess(mayEdit: () => boolean) {
    await sheet.value?.room.regainAccess(mayEdit)
  }

  async function close() {
    closed = true
    clearTimeout(retry)
    if (sheet.value) await commit()
    cancelCommitSoon()
    await opening
    for (const off of offs) off()
    offs = []
    undo?.stop()
    undo = null
    const s = sheet.value
    sheet.value = null
    await s?.close()
  }

  return {
    open: openRoom,
    isLive,
    isDayFirst,
    setDayFirst,
    conversion,
    dispatch,
    commit,
    localOnly,
    undo: () => step('undo'),
    redo: () => step('redo'),
    canUndo,
    canRedo,
    status,
    saveState,
    hasUnsent,
    editingState,
    banner,
    users,
    cursors,
    shareSelection,
    followSelection,
    restore,
    typedInputs: typedInputsOf,
    docState,
    flush,
    loseAccess,
    regainAccess,
    close,
  }
}
