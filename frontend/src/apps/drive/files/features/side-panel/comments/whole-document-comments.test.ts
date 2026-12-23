import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import { confirmed, errors } from './comment-list-fakes'
import {
  buttonNamed,
  click,
  DONE,
  fakeDrafts,
  letHandlersAttach,
  LONGEST,
  openRows,
  PLACES,
  pressedTab,
  rowButton,
  rows,
  setMounted,
  settled,
  showList,
  TOO_LONG,
  TOO_LONG_MESSAGE,
} from './comment-list-fixtures'
import CommentList from './CommentList.vue'
import type { ThreadActions } from './useThreadChanges'

vi.mock('@/platform/session', async () => {
  const { fakeSession } = await import('./comment-list-fakes')
  return fakeSession()
})

vi.mock('./useUsers', async () => {
  const { fakeUsers } = await import('./comment-list-fakes')
  return fakeUsers()
})

vi.mock('@/platform/feedback', async () => {
  const { fakeFeedback } = await import('./comment-list-fakes')
  return fakeFeedback()
})

vi.mock('frappe-ui', async () => {
  const { fakeFrappeUi } = await import('./comment-list-fakes')
  return fakeFrappeUi()
})

vi.mock('@/apps/drive/files/features/CommentAuthor.vue', async () => {
  const { fakeAuthor } = await import('./comment-list-fakes')
  return fakeAuthor()
})
vi.mock('./guestName', async () => {
  const { fakeGuestName } = await import('./comment-list-fakes')
  return fakeGuestName()
})

vi.mock('./people', async () => {
  const { fakePeople } = await import('./comment-list-fakes')
  return fakePeople()
})

describe('commenting on the whole document', () => {
  function documentBox() {
    return document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Add a comment"]')
  }

  async function type(text: string) {
    documentBox()!.value = text
    documentBox()!.dispatchEvent(new Event('input'))
    await nextTick()
  }

  function showStartableList(drafts = fakeDrafts().list) {
    const host = document.createElement('div')
    document.body.append(host)
    const list = ref<{ startDocumentComment(): Promise<void> } | null>(null)
    const props = {
      ref: list,
      threads: [DONE],
      readAt: 1,
      node: 'doc-1',
      places: PLACES,
      canComment: true,
      canShare: true,
      actions: fromPartial<ThreadActions>({ isUnsent: () => false, isNotSent: () => false }),
      drafts,
      noun: 'document' as const,
    }
    const app = createApp(() => h(CommentList, props))
    app.use(translationPlugin).mount(host)
    setMounted(app)
    return { host, start: () => list.value!.startDocumentComment() }
  }

  it('grows the box below the list on focus, and posts what is typed there without opening it', async () => {
    const { list, posted } = fakeDrafts([], ['thread-9'])
    const { host, opened } = showList({ drafts: list })
    const isBelow = !!(
      host.querySelector('ul')!.compareDocumentPosition(documentBox()!) &
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    const atFirst = [documentBox()!.rows, !!buttonNamed(host, 'Comment')]

    documentBox()!.focus()
    await nextTick()
    const onFocus = [documentBox()!.rows, !!buttonNamed(host, 'Comment')]
    await type('Ship it')
    documentBox()!.closest('form')!.requestSubmit()
    await settled()

    expect([isBelow, atFirst, onFocus, posted, opened]).toEqual([
      true,
      [1, false],
      [2, true],
      ['draft-0'],
      [],
    ])
  })

  it('posts on Enter as a reply does, and keeps a new line on Shift+Enter or with an empty box', async () => {
    const { list, posted } = fakeDrafts()
    showList({ drafts: list })
    documentBox()!.focus()
    await nextTick()
    function press(options: KeyboardEventInit) {
      const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options })
      documentBox()!.dispatchEvent(event)
      return event.defaultPrevented
    }

    const onEmpty = press({})
    await type('Ship it')
    const onShift = press({ shiftKey: true })
    const postedBeforeEnter = [...posted]
    const onEnter = press({})
    await settled()

    expect([onEmpty, onShift, postedBeforeEnter, onEnter, posted]).toEqual([
      true,
      false,
      [],
      true,
      ['draft-0'],
    ])
  })

  it('posts no comment over the limit, keeping its box and words and saying why, but posts one at it', async () => {
    const { list, posted } = fakeDrafts()
    showList({ drafts: list })

    await type(TOO_LONG)
    documentBox()!.closest('form')!.requestSubmit()
    await settled()
    const isKept = documentBox()?.value === TOO_LONG
    const postedOverLimit = [...posted]
    await type(LONGEST)
    documentBox()!.closest('form')!.requestSubmit()
    await settled()

    expect([isKept, postedOverLimit, errors, posted]).toEqual([
      true,
      [],
      [TOO_LONG_MESSAGE],
      ['draft-0'],
    ])
  })

  it('puts the cursor in the box when asked from elsewhere, leaving an open thread, and shows Open once posted', async () => {
    const { list, posted } = fakeDrafts([], ['thread-9'])
    const { host, start } = showStartableList(list)
    await click(buttonNamed(host, 'Resolved 1'))
    await click(rowButton(host, 'Fixed the title'))

    await start()
    const atStart = [document.activeElement === documentBox(), openRows(host)]
    await type('Ship it')
    documentBox()!.closest('form')!.requestSubmit()
    await settled()

    expect([atStart, posted, pressedTab(host)?.startsWith('Open')]).toEqual([
      [true, []],
      ['draft-0'],
      true,
    ])
  })

  it('puts the cursor in the box when asked from a comment on text, keeping its words as a draft row', async () => {
    const { list } = fakeDrafts([{ text: 'Half a thought' }])
    const { host, start } = showStartableList(list)

    await start()
    await settled()

    expect([document.activeElement === documentBox(), rows(host)]).toEqual([
      true,
      ['Asha Rao Draft Half a thought'],
    ])
  })

  it('keeps one box, putting the cursor back in it with its words when asked again', async () => {
    const { list } = fakeDrafts()
    const { host, start } = showStartableList(list)
    await start()
    await type('Half a thought')
    documentBox()!.blur()

    await start()

    const boxes = host.querySelectorAll('textarea[aria-label="Add a comment"]').length
    const isFocused = document.activeElement === documentBox()
    expect([boxes, list.drafts.value.length, isFocused, documentBox()?.value]).toEqual([
      1,
      1,
      true,
      'Half a thought',
    ])
  })

  it('shows only the box of a comment on text while it is written, keeping the whole-document words', async () => {
    const { list } = fakeDrafts([
      { anchor: 'document', text: 'For everyone' },
      { text: 'On the text' },
    ])
    const { host } = showList({ drafts: list })
    function boxes() {
      return [...host.querySelectorAll('textarea')].map((box) => [
        box.getAttribute('aria-label'),
        box.value,
      ])
    }

    const whileWriting = boxes()
    await click(buttonNamed(host, 'All comments'))
    await settled()

    expect([whileWriting, boxes()]).toEqual([
      [['Add a comment on the text', 'On the text']],
      [['Add a comment', 'For everyone']],
    ])
  })

  it('empties the box without asking, and asks before dropping typed words, on Discard or Esc', async () => {
    const { list } = fakeDrafts()
    const { host } = showList({ drafts: list })

    documentBox()!.focus()
    await nextTick()
    await click(buttonNamed(host, 'Discard'))
    await settled()
    const afterEmpty = [document.activeElement === documentBox(), confirmed.asked.length]
    documentBox()!.focus()
    await type('Half a thought')
    confirmed.answer = false
    await click(buttonNamed(host, 'Discard'))
    await settled()
    await letHandlersAttach()
    documentBox()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settled()
    const afterNo = documentBox()?.value
    confirmed.answer = true
    documentBox()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settled()

    expect([afterEmpty, afterNo, confirmed.asked, documentBox()?.value, list.drafts.value]).toEqual(
      [
        [false, 0],
        'Half a thought',
        ['Discard comment?', 'Discard comment?', 'Discard comment?'],
        '',
        [],
      ],
    )
  })

  it('drops a box holding only spaces when a thread opens', async () => {
    const { list } = fakeDrafts()
    const { host } = showList({ drafts: list })
    await type('   ')

    await click(rowButton(host, 'Is this right?'))
    await click(buttonNamed(host, 'All comments'))
    await settled()

    expect([documentBox()?.value, list.drafts.value, confirmed.asked]).toEqual(['', [], []])
  })

  it('keeps a box with typed words when a thread opens', async () => {
    const { host } = showList()
    await type('Half a thought')

    await click(rowButton(host, 'Is this right?'))
    await click(buttonNamed(host, 'All comments'))
    await settled()

    expect([documentBox()?.value, confirmed.asked]).toEqual(['Half a thought', []])
  })

  it('shows no place word on a comment to the whole document that is posting', () => {
    const { list } = fakeDrafts([
      { anchor: 'document', text: 'Ship it', isSent: true, isPosting: true },
    ])
    const { host } = showList({ threads: [], drafts: list })

    expect(rows(host)).toEqual([expect.stringMatching(/^Asha Rao \S.* Ship it$/)])
  })
})
