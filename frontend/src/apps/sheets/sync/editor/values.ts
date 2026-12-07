import type { Json } from '../steps'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function plain(value: unknown): Record<string, Json> {
  return JSON.parse(JSON.stringify(value))
}

export const isDefined = <Value>(value: Value | undefined | null): value is Value => value != null

export function stored<Value>(value: unknown): Value {
  // SAFETY: the kind that reads a value here is the one that wrote it; the server stores it unchanged.
  return JSON.parse(JSON.stringify(value)) as Value
}
