import type { Axis, Run } from '../ids'
import type { CellText } from '../refs'
import type {
  DateOrderStep,
  FormatStep,
  HeldObject,
  ObjectType,
  ObjectValue,
  SizeStep,
  Step,
} from '../steps'
import type { SharedWorkbook } from '../workbook'
import type { OwnTexts } from './ownTexts'

export interface CellPlace {
  sheet: string
  row: string
  col: string
}

export interface DroppedCell extends CellPlace {
  text: CellText
  before: CellText
}

export interface TypedCell {
  row: string
  col: string
  text: string
  numFmt?: string
  saw?: string
}

export interface CellArea {
  sheet: string
  rows: Run[]
  cols: Run[]
}

export interface SortKey {
  col: string
  direction: 'asc' | 'desc'
}

type Put<Type extends ObjectType = ObjectType> = {
  op: 'put'
  sheet: string
  type: Type
  id: string
  value: ObjectValue | null
  saw?: ObjectValue | null
}

type LineEdit = { sheet: string; axis: Axis } & (
  | { op: 'insert'; ids: Run; before: string | null }
  | { op: 'delete'; ids: Run[] }
  | { op: 'move'; ids: Run[]; before: string | null }
)

type TabEdit = { op: 'tab'; sheet: string } & (
  | { do: 'add'; name: string; before: string | null; mayRename?: boolean }
  | { do: 'duplicate'; from: string; name: string; before: string | null; mayRename?: boolean }
  | { do: 'rename'; name: string }
  | { do: 'move'; before: string | null }
  | { do: 'delete' }
)

export type Edit =
  | { op: 'set'; sheet: string; cells: TypedCell[] }
  | FormatStep
  | SizeStep
  | LineEdit
  | TabEdit
  | (CellArea & { op: 'sort'; by: SortKey[] })
  | { op: 'name'; name: string; to?: string; formula: string | null }
  | Put
  | Omit<DateOrderStep, 'before'>
  | { op: 'moveCells'; from: CellArea; to: CellPlace }
  | { op: 'load'; rev: number }

export type NoticeKind =
  | 'changed'
  | 'cant-undo'
  | 'gone'
  | 'deleted'
  | 'covered'
  | 'check'
  | 'sort-merged'
  | 'grid-full'
  | 'too-large'
  | 'name-taken'
  | 'renamed'
  | 'last-tab'
  | 'last-line'
  | 'no-version'
  | 'too-old'
  | 'refused'
  | 'needs-internet'
  | 'read-only'

export interface Notice {
  kind: NoticeKind
  actions: string[]
  cells: CellPlace[]
}

export type EditResult =
  | { state: 'shown' | 'pending'; memo?: unknown; tabs?: string[] }
  | { state: 'nothing' }
  | { state: 'refused'; notice: Notice }

export type Trouble =
  | 'offline'
  | 'signed-out'
  | 'stale-session'
  | 'locked'
  | 'other-user'
  | 'lost-edit'
  | 'lost-read'
  | 'too-many-cells'
  | 'new-version'
  | 'moved'

export interface SessionStatus {
  canEdit: boolean
  canChangeLayout: boolean
  unsent: number
  saving: 'saved' | 'saving' | 'unsent'
  isBehind: boolean
  isKeptOnDevice: boolean
  isOpenedOffline: boolean
  canUndo: boolean
  canRedo: boolean
  trouble: Trouble | null
}

export interface SheetUpdate {
  from: 'self' | 'others'
  tabs: string[] | 'all'
  steps: readonly Step[]
  isLayout: boolean
}

export interface SessionEvents {
  updated?(update: SheetUpdate): void
  recalculated?(): void
  reopened?(): void
  noticed?(notice: Notice): void
  dropped?(cells: readonly DroppedCell[]): void
  statusChanged?(status: SessionStatus): void
}

export interface KeptEdits {
  id: string
  at: number
  reason: 'too-old' | 'lost-edit' | 'refused'
  cells: { tab: string; row: number; col: number; text: string }[]
  objects: HeldObject[]
}

export interface CopiedCells {
  area: CellArea
  texts: string[][]
  isCut: boolean
}

export interface SheetSession {
  readonly workbook: SharedWorkbook
  readonly status: SessionStatus
  listen(events: SessionEvents): () => void
  newIds(count: number): Run | null
  readonly waitingTexts: OwnTexts
  edit(edits: Edit | readonly Edit[], memo?: unknown): EditResult
  begin(): void
  finish(memo?: unknown): EditResult
  cancel(): void
  undo(): EditResult
  redo(): EditResult
  copy(area: CellArea, isCut?: boolean): void
  copied(): CopiedCells | null
  heard(event: LiveEvent): void
  accessChanged(): Promise<void>
  sendNow(): void
  kept(): Promise<KeptEdits[]>
  discardKept(id: string): Promise<void>
  close(): Promise<void>
}

export interface SyncRequest {
  address:
    | 'open'
    | 'pull'
    | 'push'
    | 'session'
    | 'copy'
    | 'version'
    | 'copyVersion'
    | 'importNotes'
    | 'preview'
  after?: number
  seq?: number
  source?: string
  rev?: number
  file?: number | 'fast'
  body?: Uint8Array<ArrayBuffer>
  keepalive?: boolean
}

export interface SyncAnswer {
  status: number
  bytes: Uint8Array
}

export interface RoomKeys {
  epoch: number
  keys: string[]
  epoch_seconds: number
  server_time: number
}

export type LiveEvent =
  | { kind: 'changes' | 'access'; message: unknown }
  | { kind: 'online' | 'offline' | 'joined' | 'left' | 'visible' }

export interface SessionHost {
  node: string
  user: string
  request(request: SyncRequest): Promise<SyncAnswer>
  joinRooms(rooms: RoomKeys): void
}

export type NotOpened = 'old' | 'unmoved' | 'preparing' | 'failed'

export type OpenedSheet = { state: 'open'; session: SheetSession } | { state: NotOpened }

export type OpenSheet = (host: SessionHost) => Promise<OpenedSheet>

export interface PeerSelection {
  sheet: string
  row: string
  col: string
  lastRow: string
  lastCol: string
}

export interface SheetPeer {
  pid: number
  user: string
  arrival: number | null
  idleSince: number | null
  selection: PeerSelection | null
  typed: number | null
  view: PeerSelection | null
  following: number | null
}

export interface SheetPresence {
  readonly peers: readonly SheetPeer[]
  readonly ownPid: number
  readonly ownArrival: number | null
  select(selection: PeerSelection | null): void
  type(): void
  view(view: PeerSelection | null): void
  follow(pid: number | null): void
  onChange(listener: () => void): () => void
}
