import { computed, onScopeDispose, reactive, shallowRef, watch, type Ref } from 'vue'

import type { RemoteCursor } from '../../collab/presence'

const NAME_SHOWN_MS = 3000
const DOT_REACH = 6

export interface DrawnCursor {
  user: string
  label: string | null
  labelPeers: string[]
  x: number
  y: number
}

export function useRemoteCursorNames(
  cursors: Readonly<Ref<ReadonlyMap<string, Pick<RemoteCursor, 'moveKey'>>>>,
  drawn: Readonly<Ref<DrawnCursor[]>>,
) {
  const named = reactive(new Set<string>())
  const lastMoves = new Map<string, string>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  function forget(peer: string) {
    clearTimeout(timers.get(peer))
    timers.delete(peer)
    lastMoves.delete(peer)
    named.delete(peer)
  }

  function nameBriefly(peer: string) {
    clearTimeout(timers.get(peer))
    named.add(peer)
    timers.set(
      peer,
      setTimeout(() => {
        timers.delete(peer)
        named.delete(peer)
      }, NAME_SHOWN_MS),
    )
  }

  watch(
    cursors,
    (now) => {
      for (const peer of [...lastMoves.keys()]) {
        if (!now.has(peer)) forget(peer)
      }
      for (const [peer, { moveKey }] of now) {
        if (lastMoves.get(peer) === moveKey) continue
        lastMoves.set(peer, moveKey)
        nameBriefly(peer)
      }
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    for (const timer of timers.values()) clearTimeout(timer)
  })

  const pointer = shallowRef<{ x: number; y: number } | null>(null)

  const hovered = computed(() => {
    const at = pointer.value
    if (!at) return null
    const dot = drawn.value.find(
      ({ label, x, y }) =>
        label && Math.abs(at.x - x) <= DOT_REACH && Math.abs(at.y - y) <= DOT_REACH,
    )
    return dot?.user ?? null
  })

  function trackPointer(event: MouseEvent) {
    if (!drawn.value.length) return
    if (!(event.currentTarget instanceof Element)) return
    const { left, top } = event.currentTarget.getBoundingClientRect()
    pointer.value = { x: event.clientX - left, y: event.clientY - top }
  }

  function clearPointer() {
    pointer.value = null
  }

  function isFolded(cursor: DrawnCursor) {
    if (!cursor.label || hovered.value === cursor.user) return false
    return !cursor.labelPeers.some((peer) => named.has(peer))
  }

  return { isFolded, trackPointer, clearPointer }
}
