import type { Editor } from '@tiptap/core'
import { useEventListener } from '@vueuse/core'

export function useReturnFocus(editor: () => Editor) {
  let pointerLast = false
  let pressed: EventTarget | null = null
  useEventListener(
    window,
    'pointerdown',
    (event) => {
      pointerLast = true
      pressed = event.target
    },
    true,
  )
  useEventListener(window, 'keydown', () => (pointerLast = false), true)

  return (event: FocusEvent) => {
    if (!pointerLast) return
    const control = event.target
    if (!(control instanceof Element) || !control.hasAttribute('aria-expanded')) return
    if (pressed instanceof Node && control.contains(pressed)) return
    editor().commands.focus()
  }
}
