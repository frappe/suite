// Generated from src/platform/transport/__fixtures__/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'drive',
  '/api/suite/drive/',
  () => import('./validators'),
)

export type NodeGetInput = { expand?: Array<string>; node: string }

export type NodeGetOutput = { name: string; title: string; modified?: string | null }

export type NodePatchRenameInput = { title: string; node: string }

export type NodePatchRenameOutput = { name: string; title: string; modified?: string | null }

export const api = {
  nodes: {
    get: query<NodeGetInput, NodeGetOutput, 'DriveNotFound' | 'DriveForbidden'>(
      'node_get',
      'nodes.get',
      'GET',
      'nodes/{node}',
      { entity: { tag: 'Drive Node', id: 'name', version: 'modified' } },
    ),
    rename: mutation<
      NodePatchRenameInput,
      NodePatchRenameOutput,
      'DriveForbidden' | 'DriveConflict'
    >('node_patch.rename', 'nodes.rename', 'PATCH', 'nodes/{node}', {
      entity: { tag: 'Drive Node', id: 'name', version: 'modified' },
    }),
  },
} as const
