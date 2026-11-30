const PREFIX = 'suite:writer-newer-schema:'
const PAGE_LOAD = String(Date.now() + Math.random())

export function markNewerSchemaShown(node: string) {
  const key = `${PREFIX}${node}`
  try {
    const earlier = sessionStorage.getItem(key)
    sessionStorage.setItem(key, PAGE_LOAD)
    return earlier !== null && earlier !== PAGE_LOAD
  } catch {
    return false
  }
}
