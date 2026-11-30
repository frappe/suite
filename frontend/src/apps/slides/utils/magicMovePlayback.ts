import { nextTick } from 'vue'

export interface MagicMoveStep {
  readonly pairs: ReadonlyMap<string, string>
  readonly earlier: ReadonlyMap<string, number>
  readonly later: ReadonlyMap<string, number>
  readonly isReverse: boolean
  readonly moveSeconds: number
  readonly fadeSeconds: number
  readonly setNames: (names: ReadonlyMap<string, string>) => void
  readonly update: () => Promise<void>
}

interface Timing {
  readonly delay: number
  readonly duration: number
}

type Role = 'move' | 'leave' | 'arrive'

interface TextPlace {
  readonly frame: DOMRect
  readonly letters: DOMRect
}

const MS = 1000
const HALF = 0.5
const PAIRED = 'mm-p-'
const EARLIER_ONLY = 'mm-e-'
const LATER_ONLY = 'mm-l-'
const NO_NAMES: ReadonlyMap<string, string> = new Map()

let running: object | null = null

export function canMorphHere() {
  if (!('startViewTransition' in document)) {
    return false
  }

  if ('GestureEvent' in window || 'mozInnerScreenX' in window) {
    return false
  }

  return !matchMedia('(prefers-reduced-motion: reduce)').matches
}

function canMorph(step: MagicMoveStep) {
  return step.moveSeconds > 0 && canMorphHere()
}

function namesFor(step: MagicMoveStep) {
  const earlier = new Map<string, string>()
  const later = new Map<string, string>()
  for (const [index, [fromId, toId]] of Array.from(step.pairs).entries()) {
    earlier.set(fromId, `${PAIRED}${index}`)
    later.set(toId, `${PAIRED}${index}`)
  }

  for (const [index, id] of Array.from(step.earlier.keys()).entries()) {
    if (!earlier.has(id)) {
      earlier.set(id, `${EARLIER_ONLY}${index}`)
    }
  }

  const arriving = new Set(step.pairs.values())
  for (const [index, id] of Array.from(step.later.keys()).entries()) {
    if (!arriving.has(id)) {
      later.set(id, `${LATER_ONLY}${index}`)
    }
  }

  if (step.isReverse) {
    return { before: later, after: earlier }
  }

  return { before: earlier, after: later }
}

function sidesOf(step: MagicMoveStep) {
  if (step.isReverse) {
    return { beforeLayers: step.later, afterLayers: step.earlier }
  }

  return { beforeLayers: step.earlier, afterLayers: step.later }
}

function layersFor(
  step: MagicMoveStep,
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
) {
  const { beforeLayers, afterLayers } = sidesOf(step)
  const layers = new Map<string, number>()
  for (const [id, name] of before) {
    layers.set(name, beforeLayers.get(id) ?? 0)
  }

  for (const [id, name] of after) {
    layers.set(name, afterLayers.get(id) ?? 0)
  }

  return layers
}

function stackStyle(layers: ReadonlyMap<string, number>) {
  const style = document.createElement('style')
  const rules = Array.from(layers, ([name, layer]) => {
    const selector = `::view-transition-group(${name})`
    return `${selector} { z-index: ${layer}; }`
  })
  style.textContent = rules.join('\n')
  document.head.append(style)
  return style
}

function isTurned(element: HTMLElement) {
  const { transform } = getComputedStyle(element)
  if (transform == 'none') {
    return false
  }

  const { b, c } = new DOMMatrix(transform)
  return b != 0 || c != 0
}

function lettersOf(element: HTMLElement) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const rects: DOMRect[] = []
  while (walker.nextNode()) {
    range.selectNodeContents(walker.currentNode)
    const rect = range.getBoundingClientRect()
    if (rect.width) {
      rects.push(rect)
    }
  }

  if (!rects.length) {
    return null
  }

  return rects.reduce(union)
}

function union(first: DOMRect, second: DOMRect) {
  const left = Math.min(first.left, second.left)
  const top = Math.min(first.top, second.top)
  const right = Math.max(first.right, second.right)
  const bottom = Math.max(first.bottom, second.bottom)
  return new DOMRect(left, top, right - left, bottom - top)
}

function textPlaces() {
  const places = new Map<string, TextPlace>()
  for (const element of document.querySelectorAll<HTMLElement>('[data-index]')) {
    const name = element.style.getPropertyValue('view-transition-name')
    const isText = element.style.getPropertyValue('view-transition-class') == 'text'
    if (!name || !isText || isTurned(element)) {
      continue
    }

    const letters = lettersOf(element)
    if (letters) {
      places.set(name, { frame: element.getBoundingClientRect(), letters })
    }
  }

  return places
}

function placed({ frame, letters }: TextPlace, target: DOMRect) {
  const scale = target.width / letters.width
  const centerX = letters.x + letters.width * HALF - frame.x
  const centerY = letters.y + letters.height * HALF - frame.y
  const left = target.x + target.width * HALF - centerX * scale
  const top = target.y + target.height * HALF - centerY * scale
  return {
    width: `${frame.width}px`,
    transformOrigin: '0 0',
    transform: `translate(${left}px, ${top}px) scale(${scale})`,
  }
}

function moveLetters(name: string, from: TextPlace, to: TextPlace) {
  const root = document.documentElement
  const still = { transform: 'none', width: '0px', height: '0px' }
  const fill = 'both'
  root.animate([still, still], { pseudoElement: `::view-transition-group(${name})`, fill })
  const snapshots = [
    ['old', from],
    ['new', to],
  ] as const
  for (const [side, place] of snapshots) {
    const frames = [placed(place, from.letters), placed(place, to.letters)]
    root.animate(frames, { pseudoElement: `::view-transition-${side}(${name})`, fill })
  }
}

function moveTexts(before: Map<string, TextPlace>, after: Map<string, TextPlace>) {
  for (const [name, from] of before) {
    const to = after.get(name)
    if (to) {
      moveLetters(name, from, to)
    }
  }
}

function roleOf(name: string, step: MagicMoveStep): Role {
  if (name.startsWith(EARLIER_ONLY)) {
    return step.isReverse ? 'arrive' : 'leave'
  }

  if (name.startsWith(LATER_ONLY)) {
    return step.isReverse ? 'leave' : 'arrive'
  }

  return 'move'
}

function timingsFor(step: MagicMoveStep): Record<Role, Timing> {
  const move = step.moveSeconds * MS
  const fade = step.fadeSeconds * MS
  if (step.isReverse) {
    const during = { delay: fade, duration: move }
    const arrive = { delay: fade, duration: fade && move }
    return { leave: { delay: 0, duration: fade }, move: during, arrive }
  }

  const arrive = { delay: fade && move, duration: fade }
  return {
    move: { delay: 0, duration: move },
    leave: { delay: 0, duration: fade && move },
    arrive,
  }
}

function retime(step: MagicMoveStep) {
  const timings = timingsFor(step)
  for (const animation of document.getAnimations()) {
    const effect = animation.effect
    if (!(effect instanceof KeyframeEffect)) {
      continue
    }

    const [, name] = /\((.+)\)/.exec(effect.pseudoElement ?? '') ?? []
    if (name) {
      effect.updateTiming({ ...timings[roleOf(name, step)], easing: 'ease-in-out', fill: 'both' })
    }
  }
}

export async function playMagicMove(step: MagicMoveStep) {
  if (!canMorph(step)) {
    await step.update()
    return
  }

  const token = {}
  running = token
  const { before, after } = namesFor(step)
  const stack = stackStyle(layersFor(step, before, after))
  step.setNames(before)
  await nextTick()
  const textsBefore = textPlaces()
  let textsAfter = new Map<string, TextPlace>()

  const transition = document.startViewTransition(async () => {
    if (running != token) {
      return
    }

    step.setNames(after)
    await step.update()
    textsAfter = textPlaces()
  })

  try {
    await transition.ready
    moveTexts(textsBefore, textsAfter)
    retime(step)
    await transition.finished
  } catch {
  } finally {
    stack.remove()
    if (running == token) {
      running = null
      step.setNames(NO_NAMES)
    }
  }
}
