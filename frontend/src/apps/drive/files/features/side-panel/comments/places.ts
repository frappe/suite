import type { ID } from 'yjs'

import type { FileNoun } from '@/platform/collab/restoreNotices'

export const DOCUMENT_ANCHOR = 'document'

export type ThreadPlace =
  | { kind: 'document' }
  | { kind: 'text'; from: number; to: number; quote: string }
  | { kind: 'arriving'; quote: string }
  | { kind: 'deleted'; quote: string }
  | { kind: 'unplaced' }

export type ThreadPlaces = ReadonlyMap<string, ThreadPlace>

export interface CommentAnchors {
  quote: (anchor: string) => string
  ends: (anchor: string) => ID[]
}

export const WHOLE_DOCUMENT: CommentAnchors = { quote: () => '', ends: () => [] }

export type { FileNoun }

export type CommentNoun = FileNoun | 'spreadsheet'
