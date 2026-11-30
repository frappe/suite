import { onScopeDispose, shallowRef } from 'vue'

// prettier-ignore
export type Letter =
  | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M'
  | 'N' | 'O' | 'P' | 'Q' | 'R' | 'S' | 'T' | 'U' | 'V' | 'W' | 'X' | 'Y' | 'Z'

export interface KeySequenceShortcut {
  keys: readonly [Letter] | readonly [Letter, Letter]
  description: string
  group: string
  enabled?: () => boolean
  handler: (event: KeyboardEvent) => void
}

const PENDING_MS = 1500

const TYPING_TARGETS = [
  'input',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
].join(', ')

const registered = shallowRef<readonly KeySequenceShortcut[]>([])
let pending: { key: Letter; timer: ReturnType<typeof setTimeout> } | undefined

export function useKeySequences(shortcuts: readonly KeySequenceShortcut[]): void {
  if (!registered.value.length) document.addEventListener('keydown', onKeydown)
  registered.value = [...registered.value, ...shortcuts]
  onScopeDispose(() => {
    registered.value = registered.value.filter((shortcut) => !shortcuts.includes(shortcut))
    if (registered.value.length) return
    document.removeEventListener('keydown', onKeydown)
    cancelPending()
  })
}

export function liveKeySequences(): readonly KeySequenceShortcut[] {
  return registered.value.filter((shortcut) => shortcut.enabled?.() ?? true)
}

function onKeydown(event: KeyboardEvent): void {
  const first = pending?.key
  cancelPending()
  const key = plainLetter(event)
  if (!key) return
  const live = liveKeySequences()
  const match = first
    ? live.find(({ keys }) => keys[0] === first && keys[1] === key)
    : live.findLast(({ keys }) => keys.length === 1 && keys[0] === key)
  if (match) {
    event.preventDefault()
    match.handler(event)
  } else if (!first && live.some(({ keys }) => keys.length === 2 && keys[0] === key)) {
    event.preventDefault()
    pending = { key, timer: setTimeout(cancelPending, PENDING_MS) }
  }
}

function cancelPending(): void {
  if (pending) clearTimeout(pending.timer)
  pending = undefined
}

function plainLetter(event: KeyboardEvent): Letter | undefined {
  if (event.defaultPrevented || event.repeat || event.isComposing) return undefined
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return undefined
  if (isTypingTarget(event.target)) return undefined
  const key = event.key.toUpperCase()
  return isLetter(key) ? key : undefined
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(TYPING_TARGETS) !== null
}

function isLetter(key: string): key is Letter {
  return /^[A-Z]$/.test(key)
}
