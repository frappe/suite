import { onBeforeUnmount, ref, type Ref } from 'vue'

import { boxBetween, marqueeSelection, type Box, type MarqueeItem, type Point } from './marquee'

export const LISTING_ITEM = 'data-listing-item'

const THRESHOLD = 4
const EDGE = 48
const MAX_SPEED = 20
const INTERACTIVE =
  'button, a[href], input, select, textarea, [role="checkbox"], [role="button"], [role="menuitem"], [contenteditable="true"]'
const ITEM_CONTROLS = '[aria-haspopup], [role="checkbox"]'

interface Gesture {
  start: Point
  pointer: { x: number; y: number }
  onItem: boolean
  additive: boolean
  prior: string[]
  active: boolean
  scroller: HTMLElement
}

export function useMarquee(options: {
  area: Ref<HTMLElement | null>
  selection: () => readonly string[]
  select: (ids: string[]) => void
  onStart?: () => void
  onEmptyClick?: () => void
}) {
  const box = ref<Box | null>(null)
  let gesture: Gesture | null = null
  let frame = 0
  let last: string[] = []

  function onPointerdown(event: PointerEvent) {
    const area = options.area.value
    if (!area || event.pointerType !== 'mouse' || event.button !== 0) return
    const target = event.target
    if (!(target instanceof Element)) return
    const item = target.closest(`[${LISTING_ITEM}]`)
    const control = target.closest(INTERACTIVE)
    if (control && !(item?.contains(control) && !control.matches(ITEM_CONTROLS))) return
    gesture = {
      start: toArea(area, event),
      pointer: { x: event.clientX, y: event.clientY },
      onItem: !!item,
      additive: event.metaKey || event.ctrlKey || event.shiftKey,
      prior: [...options.selection()],
      active: false,
      scroller: scrollParent(area),
    }
    window.addEventListener('pointermove', onPointermove)
    window.addEventListener('pointerup', onPointerup)
    window.addEventListener('pointercancel', stop)
    area.addEventListener('dragstart', preventDefault)
  }

  function onPointermove(event: PointerEvent) {
    if (!gesture) return
    gesture.pointer = { x: event.clientX, y: event.clientY }
    if (gesture.active) return
    const area = options.area.value
    if (!area) return
    const here = toArea(area, event)
    if (Math.hypot(here.x - gesture.start.x, here.y - gesture.start.y) < THRESHOLD) return
    gesture.active = true
    last = gesture.prior
    window.getSelection()?.removeAllRanges()
    document.body.style.userSelect = 'none'
    options.onStart?.()
    frame = requestAnimationFrame(tick)
  }

  function onPointerup() {
    const ended = gesture
    stop()
    if (!ended) return
    if (ended.active) swallowNextClick()
    else if (!ended.onItem) options.onEmptyClick?.()
  }

  function tick() {
    const area = options.area.value
    if (!gesture?.active || !area) return
    const { scroller, pointer } = gesture
    scrollNearEdge(scroller, pointer.y)

    const bounds = area.getBoundingClientRect()
    const end = toArea(area, { clientX: pointer.x, clientY: pointer.y })
    const drawn = boxBetween(gesture.start, end)
    box.value = {
      left: Math.max(0, drawn.left),
      top: Math.max(0, drawn.top),
      right: Math.min(bounds.width, drawn.right),
      bottom: Math.min(bounds.height, drawn.bottom),
    }
    const selected = marqueeSelection({
      items: itemsIn(area, bounds),
      box: drawn,
      prior: gesture.prior,
      additive: gesture.additive,
    })
    if (!sameIds(selected, last)) {
      last = selected
      options.select(selected)
    }
    frame = requestAnimationFrame(tick)
  }

  function stop() {
    cancelAnimationFrame(frame)
    window.removeEventListener('pointermove', onPointermove)
    window.removeEventListener('pointerup', onPointerup)
    window.removeEventListener('pointercancel', stop)
    options.area.value?.removeEventListener('dragstart', preventDefault)
    if (gesture?.active) document.body.style.userSelect = ''
    gesture = null
    box.value = null
  }

  onBeforeUnmount(stop)
  return { box, onPointerdown }
}

function toArea(area: HTMLElement, event: { clientX: number; clientY: number }): Point {
  const bounds = area.getBoundingClientRect()
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
}

function itemsIn(area: HTMLElement, bounds: DOMRect): MarqueeItem[] {
  return [...area.querySelectorAll<HTMLElement>(`[${LISTING_ITEM}]`)].map((element) => {
    const rect = element.getBoundingClientRect()
    return {
      id: element.getAttribute(LISTING_ITEM) ?? '',
      box: {
        left: rect.left - bounds.left,
        top: rect.top - bounds.top,
        right: rect.right - bounds.left,
        bottom: rect.bottom - bounds.top,
      },
    }
  })
}

export function scrollParent(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) return parent
  }
  const root = document.scrollingElement
  return root instanceof HTMLElement ? root : document.documentElement
}

export function scrollNearEdge(scroller: HTMLElement, pointerY: number) {
  const view =
    scroller === document.scrollingElement
      ? { top: 0, bottom: window.innerHeight }
      : scroller.getBoundingClientRect()
  const speed =
    pointerY < view.top + EDGE
      ? -Math.min(MAX_SPEED, (view.top + EDGE - pointerY) / 2)
      : pointerY > view.bottom - EDGE
        ? Math.min(MAX_SPEED, (pointerY - (view.bottom - EDGE)) / 2)
        : 0
  if (speed) scroller.scrollTop += speed
}

export function swallowNextClick() {
  const swallow = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
}

function preventDefault(event: Event) {
  event.preventDefault()
}

function sameIds(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index])
}
