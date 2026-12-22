import { translate as __ } from '@/platform/translation'

export const NEWLINE = 10
const SCHEMA = 'sheets-sync/1'

export function isOnNewSync(bytes: Uint8Array): boolean {
  const end = bytes.indexOf(NEWLINE)
  if (end < 0) return false
  try {
    const head: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)))
    return typeof head === 'object' && head !== null && 'schema' in head && head.schema === SCHEMA
  } catch {
    return false
  }
}

const SAVED_COPY_START = new TextEncoder().encode('{"head":')

export function isSavedCopy(bytes: Uint8Array): boolean {
  return SAVED_COPY_START.every((byte, i) => bytes[i] === byte)
}

export const oldVersionText = () =>
  __('This version is from before Sheets moved to its new format. Make a copy to see it.')
