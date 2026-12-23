import { computed, onScopeDispose, reactive, shallowRef, watch, type Ref } from 'vue'

import type { RemoteCursor } from '../../sync/editor/presence'

const NAME_SHOWN_MS = 3000
const DOT_REACH = 6
const LABEL_PADDING = 12
const LABEL_LEFT = -1

const nameWidths = new Map<string, number>()

function nameWidth(name: string, grid: HTMLElement) {
  const known = nameWidths.get(name)
  if (known !== undefined) return known
  const ruler = document.createElement('span')
  ruler.className = 'sn-remote-cursor-label'
  for (const { name: attribute } of grid.attributes) {
    if (attribute.startsWith('data-v-')) ruler.setAttribute(attribute, '')
  }
  ruler.style.cssText = 'visibility: hidden; padding: 0; max-width: none'
  ruler.textContent = name
  grid.append(ruler)
  const width = ruler.getBoundingClientRect().width
  ruler.remove()
  nameWidths.set(name, width)
  return width
}

export interface DrawnCursor {
  user: string
  label: string | null
  labelPeers: string[]
  x: number
  y: number
}

export function useRemoteCursorNames(
  cursors: Readonly<Ref<ReadonlyMap<string, Pick<RemoteCursor, 'moveKey' | 'idle'>>>>,
  drawn: Readonly<Ref<DrawnCursor[]>>,
  measure: (name: string, grid: HTMLElement) => number = nameWidth,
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

  function isIdle(cursor: DrawnCursor) {
    return cursors.value.get(cursor.user)?.idle === true
  }

  function isLabelIdle(cursor: DrawnCursor) {
    if (!cursor.label || !cursor.labelPeers.length) return false
    return cursor.labelPeers.every((peer) => cursors.value.get(peer)?.idle === true)
  }

  function labelStyle(cursor: DrawnCursor, grid: HTMLElement | null | undefined) {
    if (!cursor.label || !grid || isFolded(cursor) || cursor.x >= grid.clientWidth) return {}
    const room = grid.clientWidth
    const full = measure(cursor.label, grid) + LABEL_PADDING
    const shift = Math.max(room - cursor.x - Math.min(full, room), -cursor.x)
    const style: Record<string, string> = {}
    if (shift < 0) style['--rc-label-left'] = `${shift + LABEL_LEFT}px`
    if (full > room) style['--rc-label-max'] = `${room}px`
    return style
  }

  return { isFolded, isIdle, isLabelIdle, trackPointer, clearPointer, labelStyle }
}
