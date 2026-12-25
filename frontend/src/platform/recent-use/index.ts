const KEY = 'suite:recent-use'
const RECENT_MS = 14 * 24 * 60 * 60 * 1000

export function rememberUse(name: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readUses(), [name]: Date.now() }))
  } catch {
    return
  }
}

export function usedRecently(name: string): boolean {
  const usedAt = readUses()[name]
  return typeof usedAt === 'number' && Date.now() - usedAt < RECENT_MS
}

function readUses(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return typeof saved === 'object' && saved !== null ? { ...saved } : {}
  } catch {
    return {}
  }
}
