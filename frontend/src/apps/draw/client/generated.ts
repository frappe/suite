// Generated from src/apps/draw/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'draw',
  '/api/suite/draw/',
  () => import('./validators'),
)

export type ConversionStatus = { state: string; reason?: string; rooms?: Rooms }

export type Rooms = {
  epoch: number
  keys: Array<string>
  epoch_seconds: number
  server_time: number
}

export type DocumentInput = { node: string }

export type DocumentOutput = {
  name: string
  node: string
  content: string
  modified: string
  conversion?: ConversionStatus
}

export const api = {
  documents: {
    get: query<DocumentInput, DocumentOutput, 'DrawingNotFound' | 'PermissionError'>(
      'document',
      'documents.get',
      'GET',
      'documents/{node}',
    ),
  },
} as const
