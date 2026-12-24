import { describe, expect, it, vi } from 'vitest'

import type { DocumentSession, DocumentVersion } from '@/apps/drive'

import type { CopyFill } from '../sync/editor/versions'
import { set, TestWorkbook } from '../sync/test-workbook'
import { copyFromVersion, nextStep, readPreview } from './versions'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const api = vi.hoisted(() => ({ mutation: vi.fn(async () => ({})) }))
vi.mock('@/api', () => ({
  api: { drive: { nodes: { trash: 'drive.nodes.trash' } } },
  client: { mutation: api.mutation },
}))

const versions = vi.hoisted(() => ({
  fillCopy: vi.fn(async (): Promise<CopyFill> => 'filled'),
  changesIn: vi.fn(async () => [{ sheet: 'Main', cell: 'A1' }]),
}))
vi.mock('../sync/editor/versions', () => versions)

const version = fromPartial<DocumentVersion>({
  seq: 4,
  kind: 'named',
  label: 'Before import',
  actor: 'ann@example.com',
  creation: '2026-10-01 09:00:00',
})

const encoded = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

const beforeTheMove = encoded({
  schema: 'sheets-document/2',
  codec: 'yjs1',
  lineage: 'l',
  state: '',
  html: null,
})

describe('readPreview', () => {
  it('lists the cells a new-sync version holds differently from the sheet now', async () => {
    const then = new TestWorkbook().do(set({ A1: 'then' }))
    const bytes = new TextEncoder().encode(
      `${JSON.stringify({ schema: 'sheets-sync/1' })}\n${JSON.stringify(then.save(0))}`,
    )
    const now = encoded(new TestWorkbook().do(set({ A1: 'now' })).save(0))

    const preview = await readPreview(version, bytes, now)

    expect(preview.version).toBe(version)
    expect(preview.changes).toEqual([{ sheet: 'Main', cell: 'A1' }])
    expect(versions.changesIn).toHaveBeenCalledWith(bytes, now)
  })

  it("shows a version from before the move without reading it, so its changes aren't listed", async () => {
    versions.changesIn.mockClear()
    const preview = await readPreview(version, beforeTheMove, encoded({}))
    expect(preview).toEqual({ version, bytes: beforeTheMove, changes: null })
    expect(versions.changesIn).not.toHaveBeenCalled()
  })
})

describe('nextStep', () => {
  it('starts at either end and wraps around', () => {
    expect(nextStep(null, 1, 3)).toBe(0)
    expect(nextStep(null, -1, 3)).toBe(2)
    expect(nextStep(2, 1, 3)).toBe(0)
    expect(nextStep(0, -1, 3)).toBe(2)
    expect(nextStep(null, 1, 0)).toBeNull()
  })
})

describe('copyFromVersion', () => {
  const copied = { name: 'node-copy', title: 'Budget (Before import)' }
  const session = (copy = vi.fn(async () => copied)) => fromPartial<DocumentSession>({ copy })
  const trashed = () =>
    expect(api.mutation).toHaveBeenCalledWith(
      'drive.nodes.trash',
      { node: 'node-copy', state: 'Trashed' },
      { silent: true },
    )

  it('copies the sheet into the folder and has the server fill the copy from the version', async () => {
    api.mutation.mockClear()
    const copy = vi.fn(async () => copied)
    const sheet = session(copy)

    const made = await copyFromVersion(sheet, 'folder-1', copied.title, 3)

    expect(made).toEqual(copied)
    expect(copy).toHaveBeenCalledWith('folder-1', copied.title)
    expect(versions.fillCopy).toHaveBeenCalledWith(sheet, 'node-copy', 3)
    expect(api.mutation).not.toHaveBeenCalled()
  })

  it('trashes a copy the server could not fill, so none is left looking like it', async () => {
    api.mutation.mockClear()
    versions.fillCopy.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    await expect(copyFromVersion(session(), 'folder-1', 'Copy', 3)).rejects.toThrow(
      'The copy could not be made',
    )
    trashed()
  })

  it('trashes a copy of a sheet that is still on the old sync', async () => {
    api.mutation.mockClear()
    versions.fillCopy.mockResolvedValueOnce('old-sync')

    await expect(copyFromVersion(session(), 'folder-1', 'Copy', 3)).rejects.toThrow(
      'The copy could not be made',
    )
    trashed()
  })

  it('says a version the server cannot convert cannot be copied', async () => {
    api.mutation.mockClear()
    versions.fillCopy.mockResolvedValueOnce({ refused: 'old_version' })

    await expect(copyFromVersion(session(), 'folder-1', 'Copy', 3)).rejects.toThrow(
      "This version can't be copied.",
    )
    trashed()
  })

  it('asks to try again when the server is too busy to fill the copy', async () => {
    versions.fillCopy.mockResolvedValueOnce({ refused: 'busy' })

    await expect(copyFromVersion(session(), 'folder-1', 'Copy', 3)).rejects.toThrow(
      'Try again in a moment.',
    )
  })
})
