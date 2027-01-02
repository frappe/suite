import { Editor } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Paragraph from '@tiptap/extension-paragraph'
import Text from '@tiptap/extension-text'
import { TextStyle } from '@tiptap/extension-text-style'
import { UndoRedo } from '@tiptap/extensions'
import { expect, it } from 'vitest'

import CleanStyles from './clean-styles'

const StyledParagraph = Paragraph.extend({
  addAttributes() {
    return { lineHeight: { default: null }, fontFamily: { default: null } }
  },
})

it('removes every invalid style and restores them all on undo', () => {
  const editor = new Editor({
    extensions: [
      Document,
      StyledParagraph,
      Text,
      TextStyle,
      UndoRedo,
      CleanStyles.configure({
        validators: {
          lineHeight: (value) => !value.endsWith('%'),
          fontFamily: (value) => value !== '""',
        },
      }),
    ],
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { lineHeight: '150%', fontFamily: '""' },
          content: [{ type: 'text', text: 'Hello' }],
        },
      ],
    },
  })

  editor.commands.cleanStyles()
  expect(editor.state.doc.firstChild?.attrs).toEqual({ lineHeight: null, fontFamily: null })

  editor.commands.undo()
  expect(editor.state.doc.firstChild?.attrs).toEqual({ lineHeight: '150%', fontFamily: '""' })
  editor.destroy()
})
