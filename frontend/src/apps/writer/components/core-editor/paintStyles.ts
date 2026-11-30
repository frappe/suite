import type { Editor } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Storage {
    styleClipboard: { painting: boolean; data: unknown }
  }
}

export function togglePainting(editor: Editor): boolean {
  const storage = editor.storage.styleClipboard
  if (storage.painting) {
    storage.painting = false
    storage.data = null
    editor.view.dispatch(editor.state.tr)
    return editor.commands.focus()
  }
  const { selection } = editor.state
  if (!selection.empty) return editor.chain().focus().storeStyles().run()
  const word = wordAround(editor)
  if (!word) return false
  editor.commands.setTextSelection(word)
  editor.commands.storeStyles()
  return editor.chain().focus().setTextSelection(selection.from).run()
}

export function watchPaintTarget(editor: Editor): () => void {
  let pending: ReturnType<typeof setTimeout> | undefined
  const paint = () => {
    clearTimeout(pending)
    const { styleClipboard } = editor.storage
    if (styleClipboard.painting && !editor.state.selection.empty) editor.commands.applyStyles()
  }
  const afterMouseUp = () => {
    clearTimeout(pending)
    pending = setTimeout(paint)
  }
  const onKeyDown = (event: KeyboardEvent) => (event.shiftKey ? clearTimeout(pending) : paint())
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === 'Shift' || !event.shiftKey) pending = setTimeout(paint, PAINT_PAUSE_MS)
  }
  const listening = new AbortController()
  const { signal } = listening
  editor.view.dom.addEventListener('mouseup', afterMouseUp, { signal })
  editor.view.dom.addEventListener('keydown', onKeyDown, { signal })
  editor.view.dom.addEventListener('keyup', onKeyUp, { signal })
  return () => {
    clearTimeout(pending)
    listening.abort()
  }
}

const PAINT_PAUSE_MS = 500

function wordAround(editor: Editor): { from: number; to: number } | null {
  const { $from } = editor.state.selection
  const text = $from.parent.textBetween(0, $from.parent.content.size, '', '\ufffc')
  const offset = $from.parentOffset
  const before = /[\p{L}\p{N}_]*$/u.exec(text.slice(0, offset))?.[0].length ?? 0
  const after = /^[\p{L}\p{N}_]*/u.exec(text.slice(offset))?.[0].length ?? 0
  const start = $from.start()
  if (before + after) return { from: start + offset - before, to: start + offset + after }
  return offset ? { from: start + offset - 1, to: start + offset } : null
}
