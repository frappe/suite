import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

import type { DocumentSession, DocumentVersion } from '@/apps/drive'

import { addSheet, axis, cellKey, initDoc, roots } from '../collab/schema'
import type { CopyFill } from '../sync/editor/versions'
import { set, TestWorkbook } from '../sync/test-workbook'
import { copyFromVersion, nextStep, readPreview } from './versions'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const api = vi.hoisted(() => ({ mutation: vi.fn(async () => ({})) }))
vi.mock('@/api', () => ({
  api: { drive: { nodes: { trash: 'drive.nodes.trash' } } },
  client: { mutation: api.mutation },
}))

const filled = vi.hoisted(() => ({ fillCopy: vi.fn(async (): Promise<CopyFill> => 'old-sync') }))
vi.mock('../sync/editor/versions', () => filled)

const version = fromPartial<DocumentVersion>({
  seq: 4,
  kind: 'named',
  label: 'Before import',
  actor: 'ann@example.com',
  creation: '2026-10-01 09:00:00',
})

function sheetDoc(cells: Record<string, string>) {
  const doc = new Y.Doc()
  initDoc(doc)
  const sheetId = addSheet(doc, 'Sheet1')
  doc.transact(() => {
    for (const [at, input] of Object.entries(cells)) {
      const [row, col] = at.split(',').map(Number)
      if (row === undefined || col === undefined)
        throw new Error('Expected a row,column cell address')
      const key = cellKey(
        sheetId,
        axis(doc, sheetId, 'rows').ensure(row),
        axis(doc, sheetId, 'cols').ensure(col),
      )
      roots(doc).inputs.set(key, input)
    }
  })
  return { doc, sheetId }
}

function storedBytes(doc: Y.Doc) {
  const state = gzipSync(Y.encodeStateAsUpdate(doc)).toString('base64')
  const record = { schema: 'sheets-document/2', codec: 'yjs1', lineage: 'l', state, html: null }
  return new TextEncoder().encode(JSON.stringify(record))
}

const oldBytes = new TextEncoder().encode(
  JSON.stringify({ schema: 'sheet/1', sheets_data: '{"sheet":{}}', head_seq: 1 }),
)

describe('readPreview', () => {
  it('lists the cells the version holds differently from the sheet now', async () => {
    const { doc: then, sheetId } = sheetDoc({ '0,0': 'old', '1,1': 'same' })
    const now = new Y.Doc()
    Y.applyUpdate(now, Y.encodeStateAsUpdate(then))
    now.transact(() => {
      const key = cellKey(
        sheetId,
        axis(now, sheetId, 'rows').idAt(0)!,
        axis(now, sheetId, 'cols').idAt(0)!,
      )
      roots(now).inputs.set(key, 'new')
    })

    const preview = await readPreview(version, storedBytes(then), Y.encodeStateAsUpdate(now))

    expect(preview.changes).toEqual([{ sheet: 'Sheet1', cell: 'A1' }])
    expect(preview.version).toBe(version)
  })

  it("shows a version from before editing together, though its changes can't be listed", async () => {
    const now = Y.encodeStateAsUpdate(sheetDoc({}).doc)
    expect((await readPreview(version, oldBytes, now)).changes).toBeNull()
  })

  it('shows a version from before the move to the new sync on a sheet that has moved', async () => {
    const { doc: then } = sheetDoc({ '0,0': 'before the move' })
    const live = new TestWorkbook().do(set({ A1: 'after the move' }))
    const now = new TextEncoder().encode(JSON.stringify(live.save(0)))

    const preview = await readPreview(version, storedBytes(then), now)

    expect(preview.version).toBe(version)
    expect(preview.changes).toBeNull()
  })

  it('refuses bytes that are no Sheets version', async () => {
    const other = new TextEncoder().encode(JSON.stringify({ schema: 'writer-document/2' }))
    await expect(readPreview(version, other, null)).rejects.toThrow("can't be shown")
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

  it("copies the sheet into the folder and writes the version into the copy's room", async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const copy = vi.fn(async () => copied)
    const write = vi.fn(
      async (
        _target: Parameters<NonNullable<Parameters<typeof copyFromVersion>[5]>>[0],
        _state: Uint8Array,
      ) => true,
    )

    const made = await copyFromVersion(
      session(copy),
      'folder-1',
      storedBytes(doc),
      copied.title,
      3,
      write,
    )

    expect(made).toEqual(copied)
    expect(copy).toHaveBeenCalledWith('folder-1', copied.title)
    const [target, state] = write.mock.calls[0] ?? []
    if (
      !target ||
      typeof target !== 'object' ||
      !('nodeId' in target) ||
      !(state instanceof Uint8Array)
    )
      throw new Error('Expected a document target and encoded workbook bytes')
    expect(target.nodeId).toBe('node-copy')
    const written = new Y.Doc()
    Y.applyUpdate(written, state)
    expect([...roots(written).inputs.values()]).toEqual(['then'])
    expect(api.mutation).not.toHaveBeenCalled()
  })

  it('trashes a copy that could not take the version, so none is left looking like it', async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const write = vi.fn(
      async (
        _target: Parameters<NonNullable<Parameters<typeof copyFromVersion>[5]>>[0],
        _state: Uint8Array,
      ) => false,
    )

    await expect(
      copyFromVersion(session(), 'folder-1', storedBytes(doc), 'Copy', 3, write),
    ).rejects.toThrow('The copy could not be made')
    expect(api.mutation).toHaveBeenCalledWith(
      'drive.nodes.trash',
      { node: 'node-copy', state: 'Trashed' },
      { silent: true },
    )
  })

  it('fills a copy of a converted sheet from a version saved before the move', async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const write = vi.fn(async () => true)
    filled.fillCopy.mockResolvedValueOnce('filled')
    const sheet = session()

    const made = await copyFromVersion(sheet, 'folder-1', storedBytes(doc), 'Copy', 3, write)

    expect(made).toEqual(copied)
    expect(filled.fillCopy).toHaveBeenCalledWith(sheet, 'node-copy', 3)
    expect(write).not.toHaveBeenCalled()
    expect(api.mutation).not.toHaveBeenCalled()
  })

  it('writes the old way when the new-sync fill fails on a sheet still on the old sync', async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const write = vi.fn(async () => true)
    filled.fillCopy.mockRejectedValueOnce(new TypeError('Failed to fetch'))

    const made = await copyFromVersion(session(), 'folder-1', storedBytes(doc), 'Copy', 3, write)

    expect(made).toEqual(copied)
    expect(write).toHaveBeenCalledOnce()
    expect(api.mutation).not.toHaveBeenCalled()
  })

  it('says a version the server cannot convert cannot be copied, without writing it the old way', async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const write = vi.fn(async () => true)
    filled.fillCopy.mockResolvedValueOnce({ refused: 'old_version' })

    await expect(
      copyFromVersion(session(), 'folder-1', storedBytes(doc), 'Copy', 3, write),
    ).rejects.toThrow("This version can't be copied.")
    expect(write).not.toHaveBeenCalled()
    expect(api.mutation).toHaveBeenCalledWith(
      'drive.nodes.trash',
      { node: 'node-copy', state: 'Trashed' },
      { silent: true },
    )
  })

  it('asks to try again when the server is too busy to fill the copy', async () => {
    const { doc } = sheetDoc({ '0,0': 'then' })
    const write = vi.fn(async () => true)
    filled.fillCopy.mockResolvedValueOnce({ refused: 'busy' })

    await expect(
      copyFromVersion(session(), 'folder-1', storedBytes(doc), 'Copy', 3, write),
    ).rejects.toThrow('Try again in a moment.')
    expect(write).not.toHaveBeenCalled()
  })

  it('makes no copy of a version from before editing together', async () => {
    const copy = vi.fn(async () => copied)
    await expect(copyFromVersion(session(copy), 'folder-1', oldBytes, 'Copy', 3)).rejects.toThrow(
      'before editing together',
    )
    expect(copy).not.toHaveBeenCalled()
  })
})
