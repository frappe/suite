import type { CollabSession } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'

import type { ImportNotes } from '../importWorkbook'
import { syncRequester } from '../session/page'
import { isRecord } from './values'

type Page = Pick<CollabSession, 'nodeId' | 'credentials'>

const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
const isRename = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every(isText)

const isCellId = (value: unknown): value is string =>
  isText(value) && /^[A-Z]{1,3}[1-9]\d{0,6}$/.test(value)

function cellsIn(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null
  const at = Object.entries(value).filter((entry): entry is [string, string] => isCellId(entry[1]))
  return at.length ? Object.fromEntries(at) : null
}

function notesIn(value: unknown): ImportNotes | null {
  if (!isRecord(value)) return null
  const { source, renamed, unknown, unknownCount, skipped } = value
  const isRead =
    isText(source) &&
    Array.isArray(renamed) &&
    renamed.every(isRename) &&
    Array.isArray(unknown) &&
    unknown.every(isText) &&
    isCount(unknownCount) &&
    isCount(skipped)
  if (!isRead) return null
  const topLeft = cellsIn(value.topLeft)
  const activeCell = cellsIn(value.activeCell)
  const { arrays, arrayCount } = value
  const hasArrays =
    Array.isArray(arrays) && arrays.length > 0 && arrays.every(isText) && isCount(arrayCount)
  return {
    source,
    renamed,
    unknown,
    unknownCount,
    skipped,
    ...(hasArrays && { arrays, arrayCount }),
    ...(topLeft && { topLeft }),
    ...(topLeft && activeCell && { activeCell }),
  }
}

export function hasImportChanges(notes: ImportNotes): boolean {
  return (
    notes.renamed.length > 0 ||
    notes.unknownCount > 0 ||
    notes.skipped > 0 ||
    (notes.arrayCount ?? 0) > 0
  )
}

export async function readImportNotes(page: Page): Promise<ImportNotes | null> {
  if (isImportNotesClosed(page.nodeId)) return null
  try {
    const { status, bytes } = await syncRequester(page)({ address: 'importNotes' })
    const answer: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return status === 200 && isRecord(answer) ? notesIn(answer.notes) : null
  } catch {
    return null
  }
}

const closedKey = (node: string) =>
  `sheets:import-notes-closed:${getCookieSessionUser() ?? 'Guest'}:${node}`

function isImportNotesClosed(node: string): boolean {
  try {
    return localStorage.getItem(closedKey(node)) !== null
  } catch {
    return false
  }
}

export function closeImportNotes(node: string): void {
  try {
    localStorage.setItem(closedKey(node), '1')
  } catch {
    return
  }
}
