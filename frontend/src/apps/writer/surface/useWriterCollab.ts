import { computed, nextTick, ref, shallowRef } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { writerAdapter } from '@/apps/writer/collab/adapter'
import { watchRemovals, type Removal } from '@/apps/writer/collab/removals'
import { keepRemovedWork } from '@/apps/writer/recovery/copies'
import {
  CollabOpenError,
  isRecoverable,
  openCollabRoom,
  type CollabRoom,
  type LostAccess,
  type Opened,
  type RoomStatus,
  type VersionRestored,
} from '@/platform/collab'
import { TransportError } from '@/platform/transport'

import { bannerFor, isKeptNowhere, openFailureFor, type BannerState } from './collabMessages'
import { markNewerSchemaShown } from './newerSchemaMark'

export type CollabMode = 'opening' | 'readonly' | 'unconverted' | 'live' | 'failed'

type EditingState = 'editing' | 'paused' | 'closed'

export interface RoomNotices {
  threadsChanged: () => void
  versionRestored: (restored: VersionRestored) => void
}

function editingStateOf(roomStatus: RoomStatus): EditingState {
  const hasLostAccess =
    roomStatus.blockReason === 'lost_edit' || roomStatus.blockReason === 'lost_read'
  if (hasLostAccess) {
    return 'closed'
  }

  const hasStopped = roomStatus.saveState === 'failed' || roomStatus.blockReason === 'offline'
  if (hasStopped) {
    return 'paused'
  }

  if (roomStatus.canWrite) {
    return 'editing'
  }

  const waiting =
    roomStatus.blockReason ||
    roomStatus.pauseReason ||
    roomStatus.holdReason ||
    roomStatus.isRestoring
  if (waiting) {
    return 'paused'
  }

  return 'closed'
}

export function useWriterCollab(
  session: DocumentSession,
  retainRecovery: () => boolean,
  mayEdit: () => boolean,
  notices: RoomNotices,
  isFrozen: () => boolean,
) {
  const mode = shallowRef<CollabMode>('opening')
  const room = shallowRef<CollabRoom | null>(null)
  const status = shallowRef<RoomStatus | null>(null)
  const openReason = ref<string | null>(null)
  const openStatus = ref<number | null>(null)
  const recoveryKept = ref(false)
  const setAside = ref<string | null>(null)
  const removedWork = ref<'kept' | 'unkept' | null>(null)
  const removedCopies = ref(0)
  const isNewerAfterReload = ref(false)
  let isNewerSchemaMarked = false
  let stopWatching = () => {}

  let isClosed = false
  let opening = 0
  let closing: Promise<void> = Promise.resolve()

  function closeRoom(oldRoom: CollabRoom | null | undefined) {
    const closingRoom = closing.then(async () => {
      await nextTick()
      await oldRoom?.close()
    })
    closing = closingRoom.catch(() => {})
    return closingRoom
  }

  function settleOpened(request: number, opened: Opened, stopRemovals: (() => void) | undefined) {
    if (isClosed || request !== opening) {
      stopRemovals?.()
      if (opened.state === 'live') {
        void opened.room.close()
      }

      return
    }

    if (opened.state !== 'live') {
      stopRemovals?.()
      mode.value = opened.state === 'unconverted' ? 'unconverted' : 'readonly'
      return
    }

    const liveRoom = opened.room
    room.value = liveRoom
    recoveryKept.value = false
    const stopStatus = liveRoom.onChange(() => syncRoomStatus(liveRoom))
    stopWatching = () => {
      stopStatus()
      stopRemovals?.()
    }

    syncRoomStatus(liveRoom)
    mode.value = 'live'
  }

  function setOpenFailure(error: unknown) {
    const hasReason = error instanceof CollabOpenError
    const hasStatus = hasReason || error instanceof TransportError
    openReason.value = hasReason ? error.reason : null
    openStatus.value = hasStatus ? error.status : null
    mode.value = 'failed'
  }

  async function open() {
    const request = ++opening
    mode.value = 'opening'
    openReason.value = null
    openStatus.value = null

    let stopRemovals: (() => void) | undefined
    try {
      const opened = await openCollabRoom({
        session,
        adapter: writerAdapter,
        onThreadsChanged: notices.threadsChanged,
        onVersionRestored: notices.versionRestored,
        watch: (openingRoom) => {
          stopRemovals = watchRemovals(openingRoom, keepRemovals)
        },
      })
      settleOpened(request, opened, stopRemovals)
    } catch (error) {
      stopRemovals?.()
      if (request !== opening || isClosed) return
      setOpenFailure(error)
    }
  }

  async function keepRemovals(removals: Removal[]) {
    const kept = await keepRemovedWork(session.nodeId, session.title.value, removals)
    if (kept === 'kept') {
      removedCopies.value++
    }

    if (removedWork.value !== 'unkept') {
      removedWork.value = kept ?? removedWork.value
    }
  }

  function syncRoomStatus(liveRoom: CollabRoom) {
    const liveStatus = liveRoom.status
    if (liveStatus.isReopenNeeded) {
      if (isKeptNowhere(liveStatus, recoveryKept.value)) {
        recoveryKept.value = retainRecovery()
      }

      if (!isKeptNowhere(liveStatus, recoveryKept.value)) {
        void rebuildRoom(liveRoom)
        return
      }
    }

    const { blockReason } = liveStatus
    const hasStopped =
      liveStatus.saveState === 'failed' || (blockReason && !isRecoverable(blockReason))
    if (hasStopped && liveStatus.unsentCount && !recoveryKept.value) {
      recoveryKept.value = retainRecovery()
    }

    if (liveStatus.hasNewerSchema && !isNewerSchemaMarked) {
      isNewerSchemaMarked = true
      isNewerAfterReload.value = markNewerSchemaShown(session.nodeId)
    }

    status.value = liveStatus
  }

  async function rebuildRoom(oldRoom: CollabRoom) {
    const request = ++opening
    stopWatching()
    setAside.value = null
    const { unsentCount, stopReason } = oldRoom.status
    if (unsentCount) {
      setAside.value = stopReason
    }

    room.value = null
    mode.value = 'opening'
    await closeRoom(oldRoom)
    if (!isClosed && request === opening) {
      await open()
    }
  }

  async function reopen() {
    if (isClosed) return
    const request = ++opening
    stopWatching()
    const oldRoom = room.value
    room.value = null
    status.value = null
    openReason.value = null
    openStatus.value = null
    mode.value = 'opening'
    await closeRoom(oldRoom)
    if (!isClosed && request === opening) await open()
  }

  function close() {
    isClosed = true
    opening += 1
    stopWatching()
    const oldRoom = room.value
    room.value = null
    void closeRoom(oldRoom).catch(() => {})
  }

  async function loseAccess(lostAccess: LostAccess) {
    await room.value?.loseAccess(lostAccess)
  }

  async function regainAccess() {
    await room.value?.regainAccess(mayEdit)
  }

  const isLive = computed(() => mode.value === 'live')
  const editingState = computed<EditingState>(() => {
    const roomStatus = status.value
    if (!isLive.value || !roomStatus) {
      return 'editing'
    }

    return editingStateOf(roomStatus)
  })
  const allowsEditing = computed(() => editingState.value === 'editing')
  const editingPaused = computed(() => editingState.value === 'paused')
  const saveState = computed(() => {
    if (!isLive.value) {
      return null
    }

    return status.value?.saveState ?? 'clean'
  })
  const unsent = computed(() => {
    const roomStatus = status.value
    if (!isLive.value || !roomStatus) {
      return 0
    }

    return roomStatus.unsentCount + roomStatus.othersUnsentCount
  })
  const paused = computed(() => {
    if (!isLive.value) {
      return null
    }

    return status.value?.pauseReason ?? null
  })
  const copiesKept = computed(() => (status.value?.keptCopyCount ?? 0) + removedCopies.value)
  const banner = computed(() => {
    const roomStatus = status.value
    if (!isLive.value || !roomStatus) {
      return null
    }

    const bannerState: BannerState = {
      ...roomStatus,
      canEdit: mayEdit(),
      hasFailed: roomStatus.saveState === 'failed',
      isRecoveryKept:
        recoveryKept.value || (roomStatus.keptCopyCount > 0 && !roomStatus.hasCopyFailed),
      setAside: setAside.value,
      removedWork: removedWork.value,
      isPolling: roomStatus.liveState === 'polling',
      isNewerAfterReload: isNewerAfterReload.value,
      isFrozen: isFrozen(),
    }
    return bannerFor(bannerState)
  })
  const openFailure = computed(() => openFailureFor(openReason.value, openStatus.value))

  return {
    mode,
    room,
    isLive,
    allowsEditing,
    editingPaused,
    saveState,
    unsent,
    paused,
    copiesKept,
    banner,
    openFailure,
    open,
    reopen,
    close,
    loseAccess,
    regainAccess,
  }
}
