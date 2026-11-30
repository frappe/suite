import { shallowRef, watch, type WatchSource } from 'vue'

import type { Thread } from '@/apps/mail/types'

export const insertByDate = (rows: Thread[], row: Thread) => {
  const at = rows.findIndex((other) => other.received_at < row.received_at)
  rows.splice(at === -1 ? rows.length : at, 0, row)
}

export function useKeptRead({
  filtering,
  scope,
  key,
}: {
  filtering: () => boolean
  scope: WatchSource
  key: (thread: Thread) => string
}) {
  const kept = shallowRef(new Map<string, Thread>())
  const released = new Set<string>()
  let generation = 0
  const clear = () => {
    released.clear()
    if (kept.value.size) kept.value = new Map()
  }
  watch(
    scope,
    () => {
      generation++
      clear()
    },
    { deep: true },
  )

  const keep = (rows: Thread[]) => {
    if (!filtering()) return
    let next: Map<string, Thread> | undefined
    for (const row of rows) {
      const k = key(row)
      if (released.has(k) && row.seen !== 1) released.delete(k)
      if (released.has(k)) continue
      const held = kept.value.get(k)
      const same =
        !!held &&
        held.seen === row.seen &&
        held.flagged === row.flagged &&
        held.received_at === row.received_at &&
        held.messages?.length === row.messages?.length
      if (row.seen === 1 ? same : !held) continue
      next ??= new Map(kept.value)
      if (row.seen === 1) next.set(k, row)
      else next.delete(k)
    }
    if (next) kept.value = next
  }

  const release = (keys: string[]) => {
    for (const k of keys) released.add(k)
    if (!keys.some((k) => kept.value.has(k))) return
    const next = new Map(kept.value)
    for (const k of keys) next.delete(k)
    kept.value = next
  }

  const withKept = (rows: Thread[]): Thread[] => {
    if (!filtering() || !kept.value.size) return rows
    const present = new Set(rows.map(key))
    const missing = [...kept.value.values()].filter((row) => !present.has(key(row)))
    if (!missing.length) return rows
    const merged = [...rows]
    for (const row of missing) insertByDate(merged, row)
    return merged
  }

  const current = () => generation

  const restore = (rows: Thread[], at: number) => {
    if (at !== generation) return
    for (const row of rows) released.delete(key(row))
    keep(rows)
  }

  return { keep, release, clear, withKept, current, restore }
}
