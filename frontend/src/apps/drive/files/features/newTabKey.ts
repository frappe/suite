import { isMacPlatform } from '@/platform/shortcuts'

const NEW_TAB_ATTRIBUTE = 'data-new-tab'

let stopWatching: (() => void) | undefined

export function isNewTabKey(event: KeyboardEvent | MouseEvent): boolean {
  return isMacPlatform() ? event.metaKey : event.ctrlKey
}

export function watchNewTabKey(event: PointerEvent): void {
  const link = event.currentTarget
  if (!(link instanceof HTMLElement)) return
  stopWatching?.()
  const controller = new AbortController()
  const { signal } = controller
  const mark = (held: boolean) => {
    link.toggleAttribute(NEW_TAB_ATTRIBUTE, held)
  }
  const follow = (input: KeyboardEvent | MouseEvent) => mark(isNewTabKey(input))
  window.addEventListener('keydown', follow, { signal })
  window.addEventListener('keyup', follow, { signal })
  window.addEventListener('blur', () => mark(false), { signal })
  link.addEventListener('pointermove', follow, { signal })
  link.addEventListener('pointerleave', () => stopWatching?.(), { signal })
  stopWatching = () => {
    controller.abort()
    mark(false)
    stopWatching = undefined
  }
  follow(event)
}
