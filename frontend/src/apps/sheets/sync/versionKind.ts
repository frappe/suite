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
