import type { ChangedCell } from '../../collab/changes'
import type { Axis, Run } from '../ids'
import type { TabLines } from '../lists'
import type {
  CellArea,
  CellPlace,
  CopiedCells,
  Edit,
  EditResult,
  KeptEdits,
  LiveEvent,
  Notice,
  NotOpened,
  RoomKeys,
  SessionHost,
  SessionStatus,
  SyncAnswer,
  SyncRequest,
} from '../session/types'
import type { DateOrder, HeldLine, HeldObject, Style } from '../steps'

export type PageEdit =
  | Edit
  | { op: 'clear'; sheet: string; rows: Run[]; cols: Run[] }
  | { op: 'numFmt'; sheet: string; row: string; col: string; numFmt: string }
  | {
      op: 'addLines'
      sheet: string
      axis: Axis
      count: number
      before: string | null
      like: string | null
      numberFormats: [across: string, numberFormat: string][]
    }

export interface TabShown {
  id: string
  objects: HeldObject[]
  rows: HeldLine[]
  cols: HeldLine[]
  looks: [row: string, col: string, style: Style][] | null
}

export interface Shown {
  seen: number
  isLayout: boolean
  isArranged: boolean
  hasNewValues: boolean
  changedCells: [tab: string, row: string, col: string][] | null
  lists: TabLines[]
  tabs: TabShown[]
  names: { name: string; formula: string }[]
  dateOrder: DateOrder | null
}

export type ToWorker =
  | { kind: 'open'; host: Pick<SessionHost, 'node' | 'user'>; newSheetOrder: DateOrder }
  | { kind: 'openVersion'; bytes: Uint8Array<ArrayBuffer> }
  | { kind: 'compare'; bytes: Uint8Array<ArrayBuffer>; now: Uint8Array<ArrayBuffer> }
  | { kind: 'client'; message: unknown }
  | { kind: 'edit'; n: number; edits: PageEdit[] }
  | { kind: 'finish'; n: number; memo: unknown }
  | { kind: 'again'; n: number; which: 'undo' | 'redo' }
  | { kind: 'show'; tabs: string[] }
  | { kind: 'pivot'; id: string; table: string[][] }
  | { kind: 'typing'; cell: CellPlace | null }
  | { kind: 'discard'; ids: string[] }
  | { kind: 'heard'; event: LiveEvent }
  | { kind: 'answer'; n: number; answer: SyncAnswer | null }
  | { kind: 'copy'; area: CellArea }
  | { kind: 'copied'; n: number }
  | { kind: 'access' | 'send' | 'close' | 'contents' }

export type FromWorker =
  | { kind: 'opened'; shown: Shown; status: SessionStatus }
  | { kind: 'notOpened'; state: NotOpened }
  | { kind: 'failed'; message: string; status: number | null; reason: string | null }
  | { kind: 'client'; message: unknown }
  | { kind: 'done'; n: number; result: EditResult }
  | { kind: 'shown'; shown: Shown }
  | { kind: 'recalculated' }
  | { kind: 'status'; status: SessionStatus }
  | { kind: 'notice'; notice: Notice }
  | { kind: 'dropped'; cells: CellPlace[] }
  | { kind: 'copied'; n: number; copied: CopiedCells | null }
  | { kind: 'kept'; edits: KeptEdits[] }
  | { kind: 'contents'; bytes: Uint8Array<ArrayBuffer> }
  | { kind: 'compared'; cells: ChangedCell[] }
  | { kind: 'request'; n: number; request: SyncRequest }
  | { kind: 'rooms'; rooms: RoomKeys }
  | { kind: 'crashed'; message: string }
  | { kind: 'closed' }
