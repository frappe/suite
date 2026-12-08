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
