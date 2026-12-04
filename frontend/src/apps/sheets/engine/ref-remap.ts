import { cellId, colLabel, parseCellId } from '../utils/cells.js'
import type { IndexMap, Rect } from './types.js'

interface RefParts {
  cd: string
  col: number
  rd: string
  row: number | null
}

type OptionalMap = IndexMap | null | undefined

const REF_ERROR = '#REF!'

const SHEET_PREFIX = String.raw`(?:'(?:[^']|'')*'|[A-Za-z_][A-Za-z0-9_.]*)!`
const REF = String.raw`\$?[A-Za-z]+\$?\d+|\$?[A-Za-z]+`
const STRING = String.raw`"(?:\\.|[^"\\])*"`

const MASTER = new RegExp(
  `(${STRING})|` +
    String.raw`(?<![A-Za-z0-9_$'!])` +
    String.raw`(${SHEET_PREFIX})?(${REF})` +
    String.raw`(?:\s*:\s*(${SHEET_PREFIX})?(${REF}))?` +
    String.raw`(?![A-Za-z0-9_(])`,
  'g',
)

function colToIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function sheetKey(prefix: string): string {
  let s = prefix.slice(0, -1)
  if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1).replace(/''/g, "'")
  return s.toLowerCase()
}

function parseRef(ref: string): RefParts | null {
  const m = ref.match(/^(\$?)([A-Za-z]+)(\$?)(\d*)$/)
  if (!m) return null
  return {
    cd: m[1] ?? '',
    col: colToIndex((m[2] ?? '').toUpperCase()),
    rd: m[3] ?? '',
    row: m[4] ? parseInt(m[4], 10) - 1 : null,
  }
}

function isColOnly(ref: string): boolean {
  return /^\$?[A-Za-z]+$/.test(ref)
}

function boxAxis(lo: number, hi: number, map: OptionalMap): [number, number] | null {
  if (!map) return [lo, hi]
  let mn = Infinity,
    mx = -Infinity
  for (let i = lo; i <= hi; i++) {
    const v = map(i)
    if (v == null || v < 0) continue
    if (v < mn) mn = v
    if (v > mx) mx = v
  }
  return mn === Infinity ? null : [mn, mx]
}

function buildRef(e: RefParts): string {
  return e.cd + colLabel(e.col) + (e.row == null ? '' : e.rd + (e.row + 1))
}

export function moveMap(from: number, to: number, count = 1): (i: number) => number {
  const end = from + count
  return (i) => {
    if (i >= from && i < end) {
      const dest = to <= from ? to : to - count
      return dest + (i - from)
    }
    if (to <= from) {
      if (i >= to && i < from) return i + count
      return i
    }
    if (i >= end && i < to) return i - count
    return i
  }
}

export function moveBy(at: number, count: number, delta: number): (i: number) => number {
  return moveMap(at, delta > 0 ? at + count + delta : at + delta, count)
}

export function insertMap(at: number, count = 1): (i: number) => number {
  return (i) => (i >= at ? i + count : i)
}

export function deleteMap(at: number, count = 1): (i: number) => number | null {
  return (i) => {
    if (i >= at && i < at + count) return null
    return i >= at + count ? i - count : i
  }
}

export function remapCellKeys<V>(obj: Record<string, V>, mapCol: OptionalMap, mapRow: OptionalMap) {
  const out: Record<string, V> = {}
  for (const [id, value] of Object.entries(obj)) {
    const p = parseCellId(id)
    if (!p) {
      out[id] = value
      continue
    }
    const nc = mapCol ? mapCol(p.col) : p.col
    if (nc == null || nc < 0) continue
    let nr: number | null | undefined = p.row
    if (mapRow) {
      nr = mapRow(p.row)
      if (nr == null || nr < 0) continue
    }
    out[cellId(nr, nc)] = value
  }
  return out
}

export function remapIndexKeys<V>(obj: Record<string, V>, map: IndexMap) {
  const out: Record<number, V> = {}
  for (const [k, value] of Object.entries(obj)) {
    const ni = map(Number(k))
    if (ni == null || ni < 0) continue
    out[ni] = value
  }
  return out
}

export function parseA1Range(
  range: unknown,
): { c0: number; c1: number; r0: number | null; r1: number | null } | null {
  if (typeof range !== 'string') return null
  const [a = '', b = ''] = range.includes(':') ? range.split(':') : [range, range]
  const pa = parseRef(a),
    pb = parseRef(b)
  if (!pa || !pb) return null
  return {
    c0: Math.min(pa.col, pb.col),
    c1: Math.max(pa.col, pb.col),
    r0: pa.row == null || pb.row == null ? null : Math.min(pa.row, pb.row),
    r1: pa.row == null || pb.row == null ? null : Math.max(pa.row, pb.row),
  }
}

export function remapRangeString<T>(
  range: T,
  {
    opSheet,
    mapCol = null,
    mapRow = null,
  }: { opSheet: string | null | undefined; mapCol?: OptionalMap; mapRow?: OptionalMap },
): T | string {
  if (typeof range !== 'string' || !range) return range
  return remapRefs('=' + range, { sheetOfFormula: opSheet, opSheet, mapCol, mapRow }).slice(1)
}

export function remapRect(rect: Rect, mapCol: OptionalMap, mapRow: OptionalMap): Rect | null {
  const cbox = boxAxis(Math.min(rect.c0, rect.c1), Math.max(rect.c0, rect.c1), mapCol)
  if (cbox === null) return null
  const rbox = boxAxis(Math.min(rect.r0, rect.r1), Math.max(rect.r0, rect.r1), mapRow)
  if (rbox === null) return null
  return { r0: rbox[0], c0: cbox[0], r1: rbox[1], c1: cbox[1] }
}

export interface RemapOptions {
  sheetOfFormula?: string | null | undefined
  opSheet?: string | null | undefined
  mapCol?: OptionalMap
  mapRow?: OptionalMap
}

export function remapRefs<T>(
  formula: T,
  { sheetOfFormula = null, opSheet = null, mapCol = null, mapRow = null }: RemapOptions = {},
): T | string {
  if (typeof formula !== 'string' || !formula.startsWith('=')) return formula
  if (opSheet == null) return formula
  const opLc = String(opSheet).toLowerCase()
  const fmLc = sheetOfFormula == null ? null : String(sheetOfFormula).toLowerCase()

  return formula.replace(
    MASTER,
    (
      match: string,
      str: string | undefined,
      sPrefix: string | undefined,
      sRef: string,
      ePrefix: string | undefined,
      eRef: string | undefined,
    ) => {
      if (str !== undefined) return match
      const isRange = eRef !== undefined
      if (!isRange && isColOnly(sRef)) return match

      const scope = sPrefix ? sheetKey(sPrefix) : fmLc
      if (scope !== opLc) return match

      const s = parseRef(sRef)
      const e = isRange ? parseRef(eRef) : null
      if (!s || (isRange && !e)) return match

      if (!isRange) {
        const nc = mapCol ? mapCol(s.col) : s.col
        if (nc == null || nc < 0) return REF_ERROR
        let nr: number | null | undefined = s.row
        if (s.row != null && mapRow) {
          nr = mapRow(s.row)
          if (nr == null || nr < 0) return REF_ERROR
        }
        return (sPrefix || '') + buildRef({ cd: s.cd, col: nc, rd: s.rd, row: nr })
      }

      if (!e) return REF_ERROR
      const eParts = e
      const cbox = boxAxis(Math.min(s.col, eParts.col), Math.max(s.col, eParts.col), mapCol)
      if (cbox === null) return REF_ERROR
      let rlo: number | null = null,
        rhi: number | null = null
      if (s.row != null && eParts.row != null) {
        const rbox = boxAxis(Math.min(s.row, eParts.row), Math.max(s.row, eParts.row), mapRow)
        if (rbox === null) return REF_ERROR
        ;[rlo, rhi] = rbox
      }
      const start = buildRef({ cd: s.cd, col: cbox[0], rd: s.rd, row: rlo })
      const end = buildRef({ cd: eParts.cd, col: cbox[1], rd: eParts.rd, row: rhi })
      return (sPrefix || '') + start + ':' + (ePrefix || '') + end
    },
  )
}
