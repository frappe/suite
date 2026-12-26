import type { Editor as TiptapEditor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { Awareness } from 'y-protocols/awareness'
import { createRelativePositionFromTypeIndex, XmlElement, XmlText, type Doc } from 'yjs'

import type { DocumentThread } from '@/apps/drive'
import { encodeAnchor } from '@/apps/writer/collab/anchors'
import { tabIdAt } from '@/apps/writer/extensions/tabs'

import { realEditors } from './writer-surface-fakes'
import {
  liveRoom,
  openedSurface,
  resetSurface,
  settled,
  type Comments,
  type EditorElement,
} from './writer-surface-fixtures'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

vi.hoisted(() => {
  vi.stubGlobal('__SUITE_BUILD__', '100')
  vi.stubEnv('DEV', false)
})

vi.mock('frappe-ui', async () => (await import('./writer-surface-fakes')).fakeFrappeUi())
vi.mock('@/apps/drive', async (importOriginal) => {
  const { fakeDrive } = await import('./writer-surface-fakes')
  return fakeDrive(await importOriginal<typeof import('@/apps/drive')>())
})
vi.mock('@/platform/session', async (importOriginal) => {
  const { fakeSession } = await import('./writer-surface-fakes')
  return fakeSession(await importOriginal<typeof import('@/platform/session')>())
})
vi.mock('@/apps/writer/components/CoreEditor.vue', async () =>
  (await import('./writer-surface-fakes')).fakeCoreEditor(),
)
vi.mock('@/apps/writer/collab', () => ({
  BODY_FIELD: 'default',
}))
vi.mock('@/platform/collab', async () =>
  (await import('./writer-surface-fakes')).fakeCollabPlatform(),
)
vi.mock('./writerDocument', async (importOriginal) => {
  const { fakeWriterDocument } = await import('./writer-surface-fakes')
  return fakeWriterDocument(await importOriginal<typeof import('./writerDocument')>())
})
vi.mock('@/apps/writer/components/CollabTextEditor.vue', async (importOriginal) => {
  const { fakeCollabTextEditor } = await import('./writer-surface-fakes')
  const real =
    await importOriginal<typeof import('@/apps/writer/components/CollabTextEditor.vue')>()
  return fakeCollabTextEditor(real)
})
vi.mock('@/platform/collab/UsersBar.vue', () => ({ default: { render: () => null } }))
vi.mock('./WriterDocumentMenu.vue', async () =>
  (await import('./writer-surface-fakes')).fakeDocumentMenu(),
)
vi.mock('@/platform/collab/names', async (importOriginal) => {
  const { fakeNames } = await import('./writer-surface-fakes')
  return fakeNames(await importOriginal<typeof import('@/platform/collab/names')>())
})
vi.mock('./VersionPreview.vue', async () =>
  (await import('./writer-surface-fakes')).fakeVersionPreview(),
)

afterEach(resetSurface)

describe('commenting from the editor', () => {
  afterEach(() => {
    localStorage.clear()
    sessionStorage.clear()
  })

  async function openedOnText(threads: (doc: Doc) => DocumentThread[] = () => []) {
    realEditors.isOn = true
    const room = liveRoom()
    const paragraph = new XmlElement('paragraph')
    paragraph.insert(0, [new XmlText('hello world')])
    room.doc.getXmlFragment('default').insert(0, [paragraph])
    const presence = { awareness: new Awareness(room.doc), peers: [], onChange: () => () => {} }
    Object.assign(room, { presence })
    room.status = { ...room.status, restoreRev: 0 }
    const comments = fromPartial<Comments>({ list: async () => ({ threads: threads(room.doc) }) })
    const root = await openedSurface(undefined, '/d/node-1', comments)
    const element = root.querySelector<EditorElement>('[data-editor] .ProseMirror')!
    return { root, editor: element.editor }
  }

  function pressCommentKeys(editor: TiptapEditor) {
    const keys = { key: 'm', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }
    editor.view.dom.dispatchEvent(new KeyboardEvent('keydown', keys))
  }

  function draftCount(root: Element) {
    return root.querySelectorAll('textarea[aria-label="Add a comment on the text"]').length
  }

  it('starts exactly one comment on the selected text on Ctrl+Alt+M', async () => {
    const { root, editor } = await openedOnText()

    editor.commands.setTextSelection({ from: 1, to: 6 })
    pressCommentKeys(editor)
    await settled()

    expect([draftCount(root), root.querySelector('aside')?.getAttribute('aria-label')]).toEqual([
      1,
      'Comments',
    ])
  })

  it('opens the whole-document box, ready to type in, on Ctrl+Alt+M with nothing selected', async () => {
    const { root, editor } = await openedOnText()

    editor.commands.setTextSelection(3)
    pressCommentKeys(editor)
    await settled()

    const box = root.querySelector('aside textarea[aria-label="Add a comment"]')
    expect([box !== null, document.activeElement === box, draftCount(root)]).toEqual([
      true,
      true,
      0,
    ])
  })

  it('lights the text of a pointed-at row, then shows it darker and in view once opened', async () => {
    const { root, editor } = await openedOnText((doc) => [threadOnWorld(doc)])
    root.querySelector<HTMLElement>('[data-open-comments]')!.click()
    await vi.waitFor(() => expect(root.querySelector('aside li')).not.toBeNull())
    const row = root.querySelector('aside li')!
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    function textClass() {
      return editor.view.dom.querySelector('[data-thread]')?.className
    }

    row.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()
    const pointed = textClass()
    row.querySelector('button')!.click()
    await nextTick()
    const textScrolls = scrolled.mock.contexts.filter(
      (element) => element instanceof HTMLSpanElement,
    )

    expect([pointed, textClass(), textScrolls.length]).toEqual(['is-lit', 'is-open', 1])
  })

  it('switches to the tab that holds the text of an opened thread', async () => {
    const { root, editor } = await openedOnText((doc) => {
      const tab = new XmlElement('tab')
      tab.setAttribute('id', 'notes')
      const paragraph = new XmlElement('paragraph')
      paragraph.insert(0, [new XmlText('hello world')])
      tab.insert(0, [paragraph])
      doc.getXmlFragment('default').push([tab])
      return [threadOnWorld(doc, paragraph)]
    })
    root.querySelector<HTMLElement>('[data-open-comments]')!.click()
    await vi.waitFor(() => expect(root.querySelector('aside li')).not.toBeNull())
    window.history.replaceState(null, '', '#main')
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    const before = editor.storage.tab.activeTabId

    root.querySelector<HTMLElement>('aside li button')!.click()
    await settled()
    const textScrolls = scrolled.mock.contexts.filter(
      (element) => element instanceof HTMLSpanElement,
    )
    const caret = tabIdAt(editor.state.doc, editor.state.selection.from)
    const editorFocused = editor.view.dom.contains(document.activeElement)
    editor.commands.insertContentAt(1, 'x')

    const after = [editor.storage.tab.activeTabId, window.location.hash]
    expect([before, ...after, caret, editorFocused, textScrolls.length]).toEqual([
      'main',
      'notes',
      '#notes',
      'notes',
      false,
      1,
    ])
  })

  async function clickWorld(editor: TiptapEditor) {
    await vi.waitFor(() => expect(editor.view.dom.querySelector('[data-thread]')).not.toBeNull())
    const world = editor.view.dom.querySelector('[data-thread]')!
    editor.view.someProp('handleClick', (click) =>
      click(editor.view, 8, fromPartial({ target: world })),
    )
    await settled()
  }

  function openThread(root: Element) {
    return root.querySelector<HTMLElement>('aside [data-open-thread]')
  }

  function listedThreads(root: Element) {
    return [...root.querySelectorAll<HTMLElement>('aside li[data-thread]')].map(
      (row) => row.dataset.thread,
    )
  }

  it('opens the panel on only the thread whose highlighted text is clicked, until All comments', async () => {
    const { root, editor } = await openedOnText((doc) => [threadOnWorld(doc), PLAN])

    await clickWorld(editor)
    const shown = [openThread(root)?.dataset.openThread, openThread(root)?.textContent]
    buttonNamed(root, 'All comments').click()
    await settled()

    expect([shown, openThread(root), listedThreads(root).sort()]).toEqual([
      ['world', expect.stringContaining('About the world')],
      null,
      ['plan', 'world'],
    ])
  })

  it('leaves the open thread for the new box on starting a comment on the text', async () => {
    const { root, editor } = await openedOnText((doc) => [threadOnWorld(doc), PLAN])
    await clickWorld(editor)

    editor.commands.setTextSelection({ from: 1, to: 6 })
    pressCommentKeys(editor)
    await settled()

    expect([draftCount(root), openThread(root), listedThreads(root)]).toEqual([1, null, []])
  })
})

const PLAN = fromPartial<DocumentThread>({
  name: 'plan',
  resolved: false,
  comments: [
    {
      name: 'c2',
      author: 'ann@example.com',
      author_name: null,
      person: { full_name: 'Ann' },
      content: 'About the plan',
      creation: new Date().toISOString(),
    },
  ],
})

function buttonNamed(root: Element, label: string) {
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('aside button')]
  return buttons.find((button) => button.textContent?.trim() === label)!
}

function threadOnWorld(doc: Doc, block = doc.getXmlFragment('default').get(0)) {
  const text = fromPartial<XmlText>(fromPartial<XmlElement>(block).get(0))
  const from = createRelativePositionFromTypeIndex(text, 6, 0)
  const to = createRelativePositionFromTypeIndex(text, 11, -1)
  const comment = {
    name: 'c1',
    author: 'ann@example.com',
    author_name: null,
    person: { full_name: 'Ann' },
    content: 'About the world',
    creation: new Date().toISOString(),
  }
  const anchor = encodeAnchor(from, to, 'world')
  return fromPartial<DocumentThread>({
    name: 'world',
    anchor,
    resolved: false,
    comments: [comment],
  })
}
