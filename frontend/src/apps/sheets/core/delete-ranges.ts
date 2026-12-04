import { moveMap } from '../engine/ref-remap.js'

interface LineSpan {
  formulaSheet: string
  sheet: string
  axis: 'row' | 'col'
  at: number
  count: number
}

export type DeleteSpan = LineSpan

export interface MoveSpan extends LineSpan {
  delta: number
}

const TOKEN = new RegExp(
  [
    '("(?:[^"]|"")*")',
    "(?<![\\p{L}\\p{N}_.$'!])((?:'(?:[^']|'')+'|[\\p{L}\\p{N}_][\\p{L}\\p{N}_.]*)!)?" +
      '(?:(\\$?[A-Za-z]{1,3})(\\$?\\d+):(\\$?[A-Za-z]{1,3})(\\$?\\d+)' +
      '|(\\$?[A-Za-z]{1,3}):(\\$?[A-Za-z]{1,3})' +
      '|(\\$?\\d+):(\\$?\\d+))(?![\\p{L}\\p{N}_.(!])',
  ].join('|'),
  'gu',
)

function colNumber(letters: string): number {
  let n = 0
  for (const ch of letters.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
  return n
}

function colLetters(n: number): string {
  let s = ''
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

export function sheetOf(prefix: string | undefined, formulaSheet: string): string {
  if (!prefix) return formulaSheet
  const name = prefix.slice(0, -1)
  return name.startsWith("'") ? name.slice(1, -1).replace(/''/g, "'") : name
}

function shrink(a: number, b: number, first: number, last: number): [number, number] {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  const inSpan = (n: number) => n >= first && n <= last
  if (inSpan(lo) && inSpan(hi)) return [a, b]
  const newLo = inSpan(lo) ? last + 1 : lo
  const newHi = inSpan(hi) ? first - 1 : hi
  return a <= b ? [newLo, newHi] : [newHi, newLo]
}

function stay(a: number, b: number, { at, count, delta }: MoveSpan): [number, number] {
  const last = at + count - 1
  const isMoved = (n: number) => n >= at && n <= last
  const inside = at >= a && last <= b && at + delta >= a && last + delta <= b
  if (inside) {
    const back = moveMap(at + delta, delta > 0 ? at : at + count, count)
    return last - at < b - a ? [back(a), back(b)] : [a, b]
  }
  const lo = isMoved(a) ? last + 1 : a
  const hi = isMoved(b) ? at - 1 : b
  return lo <= hi ? [lo, hi] : [a, b]
}

function split(part: string, letters: boolean): [string, number] {
  const abs = part.startsWith('$') ? '$' : ''
  const body = part.slice(abs.length)
  return [abs, letters ? colNumber(body) : Number(body)]
}

type Ends = (lo: number, hi: number) => [number, number]

function endsPair(p1: string, p2: string, letters: boolean, ends: Ends): [string, string] {
  const [abs1, n1] = split(p1, letters)
  const [abs2, n2] = split(p2, letters)
  const [m1, m2] = ends(n1, n2)
  const show = (n: number) => (letters ? colLetters(n) : String(n))
  return [abs1 + show(m1), abs2 + show(m2)]
}

export function shrinkRangesForDelete(formula: string, span: DeleteSpan): string {
  const last = span.at + span.count - 1
  return mapRanges(formula, span, (a, b) => shrink(a, b, span.at, last))
}

export function keepRangesForMove(formula: string, span: MoveSpan): string {
  return mapRanges(formula, span, (a, b) => stay(a, b, span))
}

function mapRanges(formula: string, span: LineSpan, ends: Ends): string {
  const target = span.sheet.toLowerCase()
  const rows = span.axis === 'row'
  return formula.replace(TOKEN, (match, str, prefix, c1, r1, c2, r2, cc1, cc2, rr1, rr2) => {
    if (str !== undefined) return match
    if (sheetOf(prefix, span.formulaSheet).toLowerCase() !== target) return match
    const sheet = prefix ?? ''
    if (c1 !== undefined) {
      if (rows) {
        const [n1, n2] = endsPair(r1, r2, false, ends)
        return `${sheet}${c1}${n1}:${c2}${n2}`
      }
      const [n1, n2] = endsPair(c1, c2, true, ends)
      return `${sheet}${n1}${r1}:${n2}${r2}`
    }
    if (cc1 !== undefined) {
      if (rows) return match
      const [n1, n2] = endsPair(cc1, cc2, true, ends)
      return `${sheet}${n1}:${n2}`
    }
    if (!rows) return match
    const [n1, n2] = endsPair(rr1, rr2, false, ends)
    return `${sheet}${n1}:${n2}`
  })
}
