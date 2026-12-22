import type { LostAccess } from '@/platform/collab'

import type { CopiedArea, SheetCell, SheetRect, SortRequest } from '../engine/types'
import type { RemoteChange } from './glue'
import type { Banner, SaveState } from './messages'
import type { Person, readPresence } from './presence'
import type { RestoreNotice } from './restore'
import type { Selection } from './selection'
import type { TypedInputs } from './typed-inputs'
import type { UndoResult } from './undo'

export interface SyncStatus {
  saveState: SaveState
  editingState: 'editing' | 'paused' | 'closed'
  banner: Banner | null
  canArrange: boolean
  hasUnsent: boolean
  isKeptOnDevice: boolean
  undoneChange: string | null
  shouldReopen: boolean
}

export interface LineChange {
  type: 'insertRows' | 'insertColumns' | 'deleteRows' | 'deleteColumns' | 'moveRows' | 'moveColumns'
  sheet: string
  at: number
  count: number
  delta?: number
  like?: number
  numberFormats?: ReadonlyMap<number, string>
}

export interface ServerEdits {
  startTyping(cell: SheetCell | null): void
  followTyping(text: string): string
  arrange(change: LineChange): Promise<boolean>
  sort(request: SortRequest): boolean
  moveCells(from: SheetRect, to: SheetCell): boolean
  copy(area: SheetRect): void
  copied(): Promise<CopiedArea | null>
}

export interface SyncEvents {
  status(): void
  remote(change: RemoteChange): void
  people(): void
  undo(): void
  dateOrder(): void
  refused(cells: SheetCell[]): void
}

export interface SheetSync {
  readonly status: SyncStatus
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly isDayFirst: boolean
  readonly splitsLargeChanges: boolean
  readonly server: ServerEdits | null
  listen(events: SyncEvents): () => void
  dispatch(command: unknown): void
  showPivot(id: string, table: readonly unknown[][], write: () => void): void
  commit(): Promise<void>
  undo(): Promise<UndoResult>
  redo(): Promise<UndoResult>
  setDayFirst(isDayFirst: boolean): void
  people(me: string, person: (user: string) => Person): ReturnType<typeof readPresence>
  shareSelection(selection: Selection | null): void
  shareTyping(): void
  shareView(view: Selection | null): void
  shareFollowing(pid: number | null): void
  sharedSelection(): Selection | null
  typedInputs(sheet: string): TypedInputs | null
  docState(): Promise<Uint8Array | null>
  restore(version: number, bytes: () => Promise<Uint8Array>): Promise<RestoreNotice>
  flush(): Promise<void>
  loseAccess(lost: LostAccess): Promise<void>
  regainAccess(mayEdit: () => boolean): Promise<void>
  close(): Promise<void>
}

export type OpenedSync =
  { state: 'live'; sync: SheetSync } | { state: 'disabled' | 'unconverted' | 'failed' | 'unmoved' }
