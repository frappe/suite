const _hasStructured = typeof structuredClone === 'function'

export function deepClone<T>(x: T): T {
  return _hasStructured ? structuredClone(x) : JSON.parse(JSON.stringify(x))
}
