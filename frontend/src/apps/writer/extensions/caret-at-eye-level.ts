import { Extension } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

const EYE_LEVEL = 0.6

export const CaretAtEyeLevel = Extension.create({
  name: 'caretAtEyeLevel',

  addProseMirrorPlugins() {
    return [new Plugin({ props: { handleScrollToSelection: holdCaretAtEyeLevel } })]
  },
})

export function holdCaretAtEyeLevel(view: EditorView): boolean {
  const scroller = view.dom.closest('#editor-scroll-container')
  if (!scroller || !view.state.selection.empty) return false
  const { top, height } = scroller.getBoundingClientRect()
  const caretBottom = view.coordsAtPos(view.state.selection.head).bottom
  scroller.scrollTop += Math.max(0, caretBottom - (top + height * EYE_LEVEL))
  return false
}
