import type { LostAccess } from '@/platform/collab'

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
  hasUnsent: boolean
  isKeptOnDevice: boolean
  undoneChange: string | null
  shouldReopen: boolean
}

export interface SyncEvents {
  status(): void
  remote(change: RemoteChange): void
  people(): void
  undo(): void
  dateOrder(): void
}

export interface SheetSync {
  readonly status: SyncStatus
  readonly canUndo: boolean
  readonly canRedo: boolean
  readonly isDayFirst: boolean
  listen(events: SyncEvents): () => void
  dispatch(command: unknown): void
  localOnly<T>(fn: () => T): T
  commit(): Promise<void>
  undo(): Promise<UndoResult>
  redo(): Promise<UndoResult>
  setDayFirst(isDayFirst: boolean): void
  people(me: string, person: (user: string) => Person): ReturnType<typeof readPresence>
  shareSelection(selection: Selection | null): void
  sharedSelection(): Selection | null
  typedInputs(sheet: string): TypedInputs | null
  docState(): Uint8Array
  restore(version: number, bytes: Uint8Array): Promise<RestoreNotice>
  flush(): Promise<void>
  loseAccess(lost: LostAccess): Promise<void>
  regainAccess(mayEdit: () => boolean): Promise<void>
  close(): Promise<void>
}

export type OpenedSync = { state: 'live'; sync: SheetSync } | { state: 'disabled' | 'unconverted' }
