import type { Awareness } from 'y-protocols/awareness'
import type * as yjs from 'yjs'

import type { Limits, OpenState } from './frames'
import type { DeviceStore } from './store'

export interface Answer {
  status: number
  bytes: Uint8Array
}

export interface Claim {
  cid: number
  lineage: string
}

export interface CollabEndpoints {
  open(sid?: string): Promise<Answer>
  pull(sinceRev: number, epoch: number): Promise<Answer>
  push(
    body: Uint8Array<ArrayBuffer>,
    options?: { keepalive?: boolean; compress?: boolean },
  ): Promise<Answer>
  stage(
    stageId: string,
    pieceIndex: number,
    body: Uint8Array<ArrayBuffer>,
    options?: { compress?: boolean },
  ): Promise<Answer>
  session(sid: string, claim?: Claim): Promise<Answer>
  suspect(rev: number): Promise<Answer>
  render(stageId: string): Promise<Answer>
  beginRestore(seenRev: number, version: number): Promise<Answer>
  cancelRestore(token: string): Promise<Answer>
}

export interface CollabAdapter {
  app: string
  schemaVersion: number
  toPeerPosition(raw: unknown): object | null
  toHtml?(doc: yjs.Doc): string
}

export interface DeviceDoc {
  store: DeviceStore
  doc: string
  title?: () => string
}

export interface OpenOptions {
  endpoints: CollabEndpoints
  expectedUser: string
  adapter: CollabAdapter
  signedIn: () => string
  device?: DeviceDoc | null
  socket?: LiveSocket | null
  pollMs?: number
  threadsChanged?: () => void
  watch?: (room: CollabRoom) => void
  versionRestored?: (restored: VersionRestored) => void
}

export interface VersionRestored {
  by: string | null
  version: { seq: number; label: string | null; takenAt: string } | null
}

export interface LiveSocket {
  connected?: boolean
  on(event: string, handler: (message: unknown) => void): unknown
  off(event: string, handler?: (message: unknown) => void): unknown
  emit(event: string, ...args: unknown[]): unknown
  connect?(): unknown
}

export type LiveState = 'joining' | 'live' | 'polling'

export interface Peer {
  pid: number
  user: string
  arrival: number | null
  idleSince: number | null
}

export interface RoomPresence {
  readonly awareness: Awareness
  readonly peers: Peer[]
  readonly ownPid: number
  readonly ownArrival: number | null
  onChange(listener: () => void): () => void
}

export type SaveState = 'clean' | 'saving' | 'unsaved' | 'failed'

export type Blocked =
  | 'signed_out'
  | 'locked'
  | 'offline'
  | 'stale_session'
  | 'other_user'
  | 'lost_edit'
  | 'lost_read'

export type LostAccess = 'lost_edit' | 'lost_read'

export type Held = 'change' | 'bad_checkpoint'

export type RestoreOutcome = 'landed' | 'unsent' | 'unchanged' | 'refused'

export interface RestoreResult {
  outcome: RestoreOutcome
  refusal?: string
  retryS?: number
}

export function isRecoverable(blocked: Blocked) {
  return blocked === 'signed_out' || blocked === 'locked' || blocked === 'offline'
}

export interface RoomStatus {
  readonly canWrite: boolean
  readonly saveState: SaveState
  readonly liveState: LiveState | null
  readonly limits: Limits | null
  readonly restoreRev: number
  readonly blockReason: Blocked | null
  readonly pauseReason: string | null
  readonly stopReason: string | null
  readonly holdReason: Held | null
  readonly isRestoring: boolean
  readonly hasNewerSchema: boolean
  readonly isReopenNeeded: boolean
  readonly isKeptOnDevice: boolean
  readonly isAtLimit: boolean
  readonly hasCopyFailed: boolean
  readonly unsentCount: number
  readonly othersUnsentCount: number
  readonly keptCopyCount: number
}

export interface CollabRoom {
  readonly doc: yjs.Doc
  readonly lineage: string
  readonly presence: RoomPresence | null
  readonly status: RoomStatus
  readonly ownClients: ReadonlySet<number>
  onChange(listener: () => void): () => void
  pull(): Promise<void>
  flush(): Promise<void>
  close(): Promise<void>
  restoreVersion(version: number, edit: () => void): Promise<RestoreResult>
  loseAccess(lostAccess: LostAccess): Promise<void>
  regainAccess(mayEdit: () => boolean): Promise<void>
  refreshAccess(mayEdit: () => boolean): Promise<void>
  isCommitted(items: readonly yjs.ID[]): boolean
}

export type Opened = { state: 'live'; room: CollabRoom } | { state: Exclude<OpenState, 'live'> }
