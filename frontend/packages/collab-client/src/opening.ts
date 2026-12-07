import * as yjs from 'yjs'

import type { Limits, RoomKeys, Row } from './frames'

export interface RoomInit {
  doc: yjs.Doc
  lineage: string
  epoch: number
  canWrite: boolean
  sid: string
  bound: boolean
}

export interface Opening {
  base: number
  schema?: number
  checkpoint: Uint8Array | null
  rows: Row[]
  limits?: Limits
  rooms?: RoomKeys
  paceMs?: number
  restoringMs?: number
  restoreRev?: number
  copied?: number
  offline?: boolean
}
