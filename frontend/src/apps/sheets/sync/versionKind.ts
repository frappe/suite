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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function readSheetBody(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const version: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!isRecord(version) || version.schema !== 'sheet/1') return null
    if (typeof version.sheets_data !== 'string') return null
    const body: unknown = JSON.parse(version.sheets_data || '{}')
    return isRecord(body) ? body : null
  } catch {
    return null
  }
}
