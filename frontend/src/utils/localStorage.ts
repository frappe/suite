function setItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

export function readBoolean(key: string, fallback = false): boolean {
  const value = localStorage.getItem(key)
  return value === null ? fallback : value === '1'
}

export function writeBoolean(key: string, value: boolean): void {
  setItem(key, value ? '1' : '0')
}

export function readString(key: string, fallback = ''): string {
  return localStorage.getItem(key) ?? fallback
}

export function writeString(key: string, value: string): void {
  setItem(key, value)
}

export function readJSON(key: string): unknown | null {
  const value = localStorage.getItem(key)
  return value === null ? null : JSON.parse(value)
}

export function writeJSON(key: string, value: unknown): void {
  setItem(key, JSON.stringify(value))
}

export function remove(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {}
}
