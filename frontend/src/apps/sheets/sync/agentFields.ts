import { colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW } from '../utils/legacy-sheet'
import { refuseField } from './agentRefusal'
import { isRecord } from './editor/values'
import type { Box } from './objects'

export type Fields = Record<string, unknown>

export const TEXT_MAX = 200

export const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
export const hasOnly = (value: Fields, fields: readonly string[]) =>
  Object.keys(value).every((field) => fields.includes(field))
export const isWholeRows = (box: Box) => box[1] === 0 && box[3] === MAX_COL - 1
export const isWholeCols = (box: Box) => box[0] === 0 && box[2] === MAX_ROW - 1
export const meets = (one: Box, other: Box) =>
  one[0] <= other[2] && other[0] <= one[2] && one[1] <= other[3] && other[1] <= one[3]

export const a1 = ([top, left, bottom, right]: Box) => {
  const first = colLabel(left) + (top + 1)
  return top === bottom && left === right ? first : `${first}:${colLabel(right)}${bottom + 1}`
}

export function known(step: Fields, fields: readonly string[]) {
  for (const field of Object.keys(step)) if (!fields.includes(field)) refuseField(field)
}

export function colNumber(value: unknown, field: string): number {
  if (typeof value !== 'string' || !/^[A-Z]{1,3}$/i.test(value)) refuseField(field)
  let col = 0
  for (const letter of value.toUpperCase()) col = col * 26 + letter.charCodeAt(0) - 64
  if (col > MAX_COL) refuseField(field)
  return col - 1
}

export function asText(value: unknown, field: string, most = TEXT_MAX): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string' || value.length > most) refuseField(field)
  return value
}

export function colorsOf(given: unknown, fields: readonly string[], field: string) {
  if (!isRecord(given) || !hasOnly(given, fields)) refuseField(field)
  const colors: Record<string, string> = {}
  for (const [name, color] of Object.entries(given)) {
    if (!isHex(color)) refuseField(field)
    colors[name] = color
  }
  return colors
}

export function defined(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}
