import type { CollabSession } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import type { ImportNotes } from '../importWorkbook'
import { syncRequester } from '../session/page'
import { isRecord } from './values'

type Page = Pick<CollabSession, 'nodeId' | 'credentials'>

const isText = (value: unknown): value is string => typeof value === 'string'
const isCount = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0
const isRename = (value: unknown): value is [string, string] =>
  Array.isArray(value) && value.length === 2 && value.every(isText)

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
  return isRead ? { source, renamed, unknown, unknownCount, skipped } : null
}

export async function readImportNotes(page: Page): Promise<ImportNotes | null> {
  try {
    const { status, bytes } = await syncRequester(page)({ address: 'importNotes' })
    const answer: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return status === 200 && isRecord(answer) ? notesIn(answer.notes) : null
  } catch {
    return null
  }
}

export function importDescription(notes: ImportNotes): string {
  const parts: string[] = []
  const more = notes.unknownCount - notes.unknown.length
  if (notes.unknown.length) {
    const cells = notes.unknown.join(', ')
    parts.push(
      more > 0
        ? __('{0} formulas use functions Sheets does not have and show #NAME?: {1} and {2} more.', [
            notes.unknownCount,
            cells,
            more,
          ])
        : __('Formulas that use functions Sheets does not have show #NAME?: {0}.', [cells]),
    )
  }
  if (notes.renamed.length) {
    const renamed = notes.renamed.map(([from, to]) => `${from} → ${to}`).join(', ')
    parts.push(__('Sheet names that are not allowed were changed: {0}.', [renamed]))
  }
  if (notes.skipped) parts.push(__('{0} cells outside the grid were left out.', [notes.skipped]))
  return parts.join(' ')
}

const closedKey = (node: string) =>
  `sheets:import-notes-closed:${getCookieSessionUser() ?? 'Guest'}:${node}`

export function isImportNotesClosed(node: string): boolean {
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
