// Generated from src/apps/draw/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type DocumentOutputConversionStatus = {
  state: string
  reason?: string
  rooms?: DocumentOutputRooms
}

export type DocumentOutputRooms = {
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
  conversion?: DocumentOutputConversionStatus
}

export type DocumentError = 'DrawingNotFound' | 'PermissionError'

const operationDocument: QueryRef<DocumentInput, DocumentOutput, DocumentError> = {
  id: 'document',
  owner: 'draw',
  kind: 'query',
  publicName: 'documents.get',
  method: 'GET',
  path: 'documents/{node}',
  prefix: '/api/suite/draw/',
  pathParams: ['node'],
  nodeParams: ['node'],
  entity: null,
  errors: ['DrawingNotFound', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).validatorsOf('document'),
}

export const api = {
  documents: {
    get: operationDocument,
  },
} as const
