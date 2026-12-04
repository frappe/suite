import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { emptyCopy, set } from '../sync/test-workbook'
import { APPLY_VERSION } from '../sync/version'
import { addSheet, axis, cellKey, initDoc, roots } from './schema'
import { docSheets } from './stores'

const DIST = path.resolve(__dirname, '../../../../../suite/sheets/content/dist')
const CHECKER = path.join(DIST, 'checker.cjs')
const CONVERTER = path.join(DIST, 'converter.cjs')
const VERSION = fromPartial<string>(
  JSON.parse(fs.readFileSync(path.resolve(DIST, '../converter-version.json'), 'utf8')).version,
)

function framed(parts: Uint8Array[]): Buffer {
  return Buffer.concat(
    parts.flatMap((part) => {
      const length = Buffer.alloc(4)
      length.writeUInt32LE(part.length)
      return [length, Buffer.from(part)]
    }),
  )
}

function run(bundle: string, header: unknown, ...rest: Uint8Array[]): Record<string, unknown> {
  const real = fs.realpathSync(bundle)
  const child = spawnSync(
    process.execPath,
    ['--permission', `--allow-fs-read=${real}`, '--expose-gc', real],
    { input: framed([Buffer.from(JSON.stringify(header)), ...rest]), env: {}, timeout: 60_000 },
  )
  if (child.status !== 0) throw new Error(`exit ${child.status}: ${child.stderr.toString()}`)
  return fromPartial<Record<string, unknown>>(JSON.parse(child.stdout.toString()))
}

describe.skipIf(!fs.existsSync(CONVERTER))('converter bundle under --permission', () => {
  it('answers its version to an empty request', () => {
    expect(run(CONVERTER, {})).toEqual({ version: VERSION })
  })

  it('converts a develop body into a doc the browsers can open', { timeout: 60_000 }, () => {
    const legacy = {
      sheets_data: JSON.stringify({
        sheet: { v: 2, sheets: { Budget: { rows: { '0': ['Rent', '1200'] } } } },
      }),
    }
    const answer = run(CONVERTER, { legacy, maxState: 4 * 1024 * 1024 })
    expect(answer).toMatchObject({ kind: 'converted', version: VERSION, dropped: [] })
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Buffer.from(fromPartial<string>(answer.state), 'base64'))
    expect(docSheets(doc).map((s) => s.name)).toEqual(['Budget'])
    expect([...roots(doc).inputs.values()].sort()).toEqual(['1200', 'Rent'])
    expect(answer.html).toContain('<td>Rent</td>')
  })

  it('makes the next saved copy of a sheet on the new sync', { timeout: 60_000 }, () => {
    const pack = (value: unknown) => gzipSync(JSON.stringify(value))
    const parts = [{ files: 1, ...emptyCopy }, { ops: [set({ A1: '5', B1: '=A1*2' })] }].map(pack)
    const answer = run(CONVERTER, { copy: { files: 1, rev: 1, revs: [1], old: [] } }, ...parts)
    const copy = fromPartial<{ apply: number; rev: number; files: string[] }>(answer.copy)
    expect(copy).toMatchObject({ apply: APPLY_VERSION, rev: 1 })
    expect(JSON.parse(gunzipSync(Buffer.from(copy.files[0]!, 'base64')).toString())).toMatchObject({
      files: 1,
      chunks: { 'c0.1-0': { rows: [['0.1', ['5', '=A1*2']]] } },
    })
  })

  it('refuses a doc over maxState', { timeout: 60_000 }, () => {
    const legacy = {
      sheets_data: JSON.stringify({ sheet: { v: 2, sheets: { S: { rows: { '0': ['x'] } } } } }),
    }
    expect(run(CONVERTER, { legacy, maxState: 8 })).toEqual({
      kind: 'failed',
      reason: 'too_large',
      version: VERSION,
    })
  })
})

describe.skipIf(!fs.existsSync(CHECKER))('checker bundle under --permission', () => {
  function rows() {
    const doc = new Y.Doc()
    initDoc(doc)
    const sheetId = addSheet(doc, 'Sheet1')
    const checkpoint = Y.encodeStateAsUpdate(doc)
    const out: Uint8Array[] = []
    doc.on('update', (u: Uint8Array) => out.push(u))
    const key = cellKey(
      sheetId,
      axis(doc, sheetId, 'rows').ensure(0),
      axis(doc, sheetId, 'cols').ensure(0),
    )
    roots(doc).inputs.set(key, '=1+1')
    return { doc, checkpoint, out }
  }

  it('finds no fault in what the glue writes', () => {
    const { checkpoint, out } = rows()
    expect(run(CHECKER, { mode: 'judge' }, checkpoint, ...out)).toMatchObject({ verdict: 'clean' })
  })

  it('names the first row the editor could not take', () => {
    const { doc, checkpoint, out } = rows()
    doc.getArray('stray').push([1])
    expect(run(CHECKER, { mode: 'judge' }, checkpoint, ...out)).toMatchObject({
      verdict: 'bad',
      index: out.length - 1,
      reason: 'schema: unknown root',
    })
  })

  it('answers whether a checkpoint covers rows', () => {
    const { doc, checkpoint, out } = rows()
    const full = Y.encodeStateAsUpdate(doc)
    expect(run(CHECKER, { mode: 'covers' }, full, ...out)).toMatchObject({ covered: true })
    expect(run(CHECKER, { mode: 'covers' }, checkpoint, ...out)).toMatchObject({ covered: false })
  })
})
