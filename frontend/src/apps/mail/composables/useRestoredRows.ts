import { shallowRef, watch, type WatchSource } from 'vue'

import type { Thread } from '@/apps/mail/types'

import { insertByDate } from './useKeptRead'

export function useRestoredRows({
  key,
  scope,
  reread,
}: {
  key: (thread: Thread) => string
  scope: WatchSource
  reread: () => Promise<unknown>
}) {
  const held = shallowRef(new Map<string, { row: Thread; hold: symbol }>())
  const places = new WeakMap<Thread, string | null>()
  watch(
    scope,
    () => {
      if (held.value.size) held.value = new Map()
    },
    { deep: true },
  )

  const release = (keys: string[], hold?: symbol) => {
    const going = keys.filter(
      (k) => held.value.has(k) && (!hold || held.value.get(k)!.hold === hold),
    )
    if (!going.length) return
    const next = new Map(held.value)
    for (const k of going) next.delete(k)
    held.value = next
  }

  const leaving = (rows: Thread[], list: Thread[]) => {
    for (const row of rows) {
      const at = list.findIndex((other) => key(other) === key(row))
      if (at !== -1) places.set(row, at ? key(list[at - 1]) : null)
    }
    release(rows.map(key))
  }

  const hold = (rows: Thread[], inverted: Promise<unknown>) => {
    if (!rows.length) return
    const hold = Symbol('hold')
    const next = new Map(held.value)
    for (const row of rows) next.set(key(row), { row, hold })
    held.value = next
    void inverted
      .then(reread, () => {})
      .catch(() => {})
      .finally(() => release(rows.map(key), hold))
  }

  const withRestored = (rows: Thread[]): Thread[] => {
    if (!held.value.size) return rows
    const present = new Set(rows.map(key))
    const missing = [...held.value.values()].flatMap(({ row }) =>
      present.has(key(row)) ? [] : [row],
    )
    if (!missing.length) return rows
    const merged = [...rows]
    for (const row of missing) {
      const after = places.get(row)
      const follows = after ? merged.findIndex((other) => key(other) === after) : -1
      if (after === null) merged.unshift(row)
      else if (follows !== -1) merged.splice(follows + 1, 0, row)
      else insertByDate(merged, row)
    }
    return merged
  }

  return { leaving, hold, withRestored }
}
