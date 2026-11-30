import { Extension } from '@tiptap/core'

interface CommentShortcutOptions {
  onText: () => void
  onDocument: () => void
}

export const CommentShortcut = Extension.create<CommentShortcutOptions>({
  name: 'commentShortcut',

  addOptions() {
    return { onText: () => {}, onDocument: () => {} }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-m': () => {
        if (this.editor.state.selection.empty) {
          this.options.onDocument()
        } else {
          this.options.onText()
        }

        return true
      },
    }
  },
})
