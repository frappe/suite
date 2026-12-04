import { Editor } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

import { extensions } from '@/apps/slides/stores/tiptapSetup'

import { convertLegacy } from './conversion'
import { elementText } from './deck'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))

const MAX_STATE = 4 * 1024 * 1024
const MARKED_BREAK = '<p><span style="font-size: 24px; color: rgb(255, 0, 0)">one<br>two</span></p>'
const editors: Editor[] = []

afterEach(() => {
  while (editors.length) {
    editors.pop()?.destroy()
  }
})

function convertedState() {
  const elements = [{ id: 'element', type: 'text', content: MARKED_BREAK }]
  const answer = convertLegacy({ slides: [{ id: 'slide', elements }] }, MAX_STATE)
  if (answer.kind !== 'converted') {
    throw new Error(JSON.stringify(answer))
  }

  return answer.state
}

function open(state: Uint8Array) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, state, 'remote')
  const writes = vi.fn()
  doc.on('update', writes)
  const collaboration = Collaboration.configure({ fragment: elementText(doc, 'element') })
  const mount = document.createElement('div')
  document.body.append(mount)
  const editor = new Editor({ element: mount, extensions: [...extensions, collaboration] })
  editors.push(editor)
  return { doc, editor, writes }
}

function breakMarks(editor: Editor) {
  const found: { name: string; attrs: Record<string, unknown> }[][] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'hardBreak') {
      found.push(node.marks.map(({ type, attrs }) => ({ name: type.name, attrs })))
    }
  })
  return found
}

const FONT_AND_COLOUR = [
  {
    name: 'textStyle',
    attrs: expect.objectContaining({ fontSize: '24px', color: 'rgb(255, 0, 0)' }),
  },
]

describe('a marked hard break in a converted deck', () => {
  it('opens without writing and keeps its marks through an edit in another tab', () => {
    const state = convertedState()
    const one = open(state)
    expect(breakMarks(one.editor)).toEqual([FONT_AND_COLOUR])
    expect(one.writes).not.toHaveBeenCalled()
    const other = open(state)
    one.doc.on('update', (update, origin) => {
      if (origin !== 'remote') {
        Y.applyUpdate(other.doc, update, 'remote')
      }
    })

    one.editor.commands.insertContentAt(2, 'x')

    expect(other.editor.getText()).toContain('oxne')
    expect(breakMarks(other.editor)).toEqual([FONT_AND_COLOUR])
    expect(breakMarks(one.editor)).toEqual([FONT_AND_COLOUR])
  })
})
