const MIN_SECONDS = 1
const MAX_SECONDS = 3600

export function advanceSeconds(stored) {
  const text = String(stored ?? '').trim()
  if (!text) {
    return null
  }

  const seconds = Number(text)
  if (!Number.isFinite(seconds)) {
    return null
  }

  return Math.min(Math.max(seconds, MIN_SECONDS), MAX_SECONDS)
}
