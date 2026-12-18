import * as Y from 'yjs'

import type { RoomStatus } from '@/platform/collab'

import {
  bannerFor,
  editingStateOf,
  hasUnsentWork,
  saveStateOf,
  undoneChangeNotice,
} from './messages'
import { readPresence, sendFollowing, sendSelection, sendTyping, sendView } from './presence'
import { restoreVersion } from './restore'
import { openSheetRoom, type OpenSheetOptions, type SheetRoom } from './room'
import { isDocDayFirst, roots, setDateOrder } from './schema'
import { selectionFromIds, selectionToIds, type SavedSelection, type Selection } from './selection'
import type { OpenedSync, SheetSync, SyncStatus } from './sheet-sync'
import { typedInputs } from './typed-inputs'
import { createUndo } from './undo'

export interface OpenSyncOptions extends OpenSheetOptions {
  getSelection: () => Selection | null
}

export async function openYjsSync({
  getSelection,
  ...options
}: OpenSyncOptions): Promise<OpenedSync> {
  const opened = await openSheetRoom(options)
  if (opened.state !== 'live') return opened
  return { state: 'live', sync: yjsSync(opened.sheet, getSelection) }
}

function statusOf(status: RoomStatus): SyncStatus {
  const { isKeptOnDevice, isReopenNeeded, unsentCount } = status
  const undoneChange = undoneChangeNotice(status)
  return {
    saveState: saveStateOf(status),
    editingState: editingStateOf(status),
    banner: bannerFor(status),
    canArrange: true,
    hasUnsent: hasUnsentWork(status),
    isKeptOnDevice,
    undoneChange,
    shouldReopen: isReopenNeeded && (undoneChange !== null || !unsentCount || isKeptOnDevice),
  }
}

function yjsSync(sheet: SheetRoom, getSelection: () => Selection | null): SheetSync {
  const { room, glue, doc } = sheet
  const undo = createUndo({ doc, glue, getSelection })
  const { meta } = roots(doc)
  let selected: SavedSelection | null = null

  return {
    get status() {
      return statusOf(room.status)
    },
    get canUndo() {
      return undo.canUndo()
    },
    get canRedo() {
      return undo.canRedo()
    },
    get isDayFirst() {
      return isDocDayFirst(doc)
    },
    splitsLargeChanges: false,
    listen(events) {
      meta.observe(events.dateOrder)
      const offs = [
        () => meta.unobserve(events.dateOrder),
        room.onChange(events.status),
        glue.onRemote(events.remote),
        room.presence?.onChange(events.people),
        undo.onChange(events.undo),
      ]
      return () => offs.forEach((off) => off?.())
    },
    dispatch: glue.dispatch,
    server: null,
    showPivot: (_id, _table, write) => glue.localOnly(write),
    commit: glue.commit,
    undo: undo.undo,
    redo: undo.redo,
    setDayFirst: (isDayFirst) => setDateOrder(doc, isDayFirst ? 'dmy' : 'mdy', glue.localOrigin),
    people(me, person) {
      if (!room.presence) return { users: [], cursors: new Map(), followers: 0 }
      return readPresence(room.presence, doc, me, person)
    },
    shareSelection(selection) {
      selected = selectionToIds(doc, selection)
      if (room.presence) sendSelection(room.presence, doc, selection)
    },
    shareTyping() {
      if (room.presence) sendTyping(room.presence)
    },
    shareView(view) {
      if (room.presence) sendView(room.presence, doc, view)
    },
    shareFollowing(pid) {
      if (room.presence) sendFollowing(room.presence, pid)
    },
    sharedSelection: () => selectionFromIds(doc, selected),
    typedInputs: (name) => typedInputs(doc, name),
    docState: async () => Y.encodeStateAsUpdate(doc),
    async restore(version, bytes) {
      await glue.settled()
      return restoreVersion(room, version, await bytes())
    },
    async flush() {
      await glue.settled()
      await room.flush()
    },
    loseAccess: (lost) => room.loseAccess(lost),
    regainAccess: (mayEdit) => room.regainAccess(mayEdit),
    close() {
      undo.stop()
      return sheet.close()
    },
  }
}
