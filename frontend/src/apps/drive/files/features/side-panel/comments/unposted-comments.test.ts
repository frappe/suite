import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { confirmed, me } from './comment-list-fakes'
import {
  buttonNamed,
  click,
  DONE,
  fakeDrafts,
  mounted,
  ON_TEXT,
  openRows,
  pressedTab,
  rowButton,
  rows,
  settled,
  showList,
  WHOLE,
} from './comment-list-fixtures'
import { keepDraft, readDrafts } from './commentDrafts'
import { useCommentDrafts } from './useCommentDrafts'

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

describe('comments not yet posted', () => {
  function menus(host: Element) {
    return host.querySelectorAll('button[aria-label="More comment actions"]').length
  }

  it('shows a comment on text on its own while written, then sent ones as the first rows', async () => {
    const { list } = fakeDrafts([
      { text: '' },
      { text: 'On its way', isSent: true, isPosting: true },
      { text: 'Refused', isSent: true },
    ])
    const { host } = showList({ threads: [WHOLE], drafts: list })
    await settled()
    const box = host.querySelector('textarea[aria-label="Add a comment on the text"]')!
    const whileWriting = [
      host.querySelectorAll('textarea').length,
      document.activeElement === box,
      rows(host),
    ]

    await click(buttonNamed(host, 'All comments'))
    await settled()

    expect([whileWriting, rows(host)]).toEqual([
      [1, true, []],
      [
        expect.stringMatching(/^Asha Rao \S.* On its way$/),
        'Asha Rao Not posted · Retry Refused',
        expect.stringMatching(/^Ben Ito .* Looks good overall$/),
      ],
    ])
  })

  it('keeps a written comment on text as a draft row on All comments, even after the panel reopens, and brings it back on a click', async () => {
    const { list } = fakeDrafts([{ text: 'Half a thought' }])
    const first = showList({ threads: [WHOLE], drafts: list }).host
    await settled()
    await click(buttonNamed(first, 'All comments'))
    await settled()
    const isRowFocused = document.activeElement === first.querySelector('[data-draft] button')
    mounted!.unmount()

    const { host } = showList({ threads: [WHOLE], drafts: list })
    await settled()
    const [firstRow] = rows(host)
    const onList = [
      host.querySelectorAll('textarea[aria-label="Add a comment on the text"]').length,
      firstRow,
    ]
    host.querySelector<HTMLElement>('button[aria-label="Open draft: Half a thought"]')?.click()
    await settled()
    const box = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Add a comment on the text"]',
    )

    expect([isRowFocused, onList, box?.value, document.activeElement === box]).toEqual([
      true,
      [0, 'Asha Rao Draft Half a thought'],
      'Half a thought',
      true,
    ])
  })

  it('holds only written comments when leaving a blank one from Resolved, and shows them on Open', async () => {
    const { list } = fakeDrafts()
    const { host } = showList({ threads: [WHOLE, DONE], drafts: list })
    await settled()
    await click(buttonNamed(host, 'Resolved 1'))
    list.start('on-some-text')
    list.start('on-some-text')
    await settled()
    list.write(list.drafts.value[0]!, 'Half a thought')

    await click(buttonNamed(host, 'All comments'))
    await settled()

    const [firstRow] = rows(host)
    expect([pressedTab(host), firstRow, list.drafts.value.map(({ text }) => text)]).toEqual([
      'Open 1',
      'Asha Rao Draft Half a thought',
      ['Half a thought'],
    ])
  })

  it('keeps a written comment on text as a draft row once another is started with the panel closed, and posted', async () => {
    const { list } = fakeDrafts([{ text: 'Half a thought' }], ['thread-9'])
    list.start('on-some-text')
    const { host } = showList({ threads: [WHOLE], drafts: list })
    await settled()
    list.write(list.drafts.value[1]!, 'Second thought')

    host.querySelector('form')!.requestSubmit()
    await settled()

    expect([
      host.querySelectorAll('textarea[aria-label="Add a comment on the text"]').length,
      rows(host),
    ]).toEqual([0, ['Asha Rao Draft Half a thought', expect.stringMatching(/^Ben Ito /)]])
  })

  it('shows written comments kept from before a reload as draft rows, not in the box, and drops blank ones', async () => {
    keepDraft(me.id, 'doc-1', {
      clientId: 'a',
      anchor: 'on-some-text',
      text: 'First',
      isSent: false,
    })
    keepDraft(me.id, 'doc-1', {
      clientId: 'b',
      anchor: 'on-some-text',
      text: 'Second',
      isSent: false,
    })
    keepDraft(me.id, 'doc-1', {
      clientId: 'c',
      anchor: 'on-some-text',
      text: ' ',
      isSent: false,
    })
    const drafts = useCommentDrafts({
      session: fromPartial({ nodeId: 'doc-1' }),
      user: me.id,
      room: () => null,
      refreshThreads: async () => {},
    })

    const { host } = showList({ threads: [], drafts })
    await settled()

    expect([
      host.querySelectorAll('textarea[aria-label="Add a comment on the text"]').length,
      rows(host),
      readDrafts(me.id, 'doc-1').map(({ text }) => text),
    ]).toEqual([0, ['Asha Rao Draft First', 'Asha Rao Draft Second'], ['First', 'Second']])
  })

  it('posts from the box and retries from Retry, opening the thread once Drive takes it', async () => {
    const { list, posted } = fakeDrafts(
      [{ text: 'New words' }, { text: 'Refused', isSent: true }],
      [null, 'thread-9'],
    )
    const { host, opened } = showList({ drafts: list })

    host.querySelector('form')!.requestSubmit()
    await settled()
    const refused = [...host.querySelectorAll('li')].find((row) =>
      row.textContent?.includes('Refused'),
    )
    await click(buttonNamed(refused!, 'Retry'))
    await settled()

    expect([posted, opened]).toEqual([['draft-0', 'draft-1'], ['thread-9']])
  })

  it('puts the cursor on All comments in the thread a comment on text opens once Drive takes it', async () => {
    const { list } = fakeDrafts([{ text: 'New words' }], [WHOLE.name])
    const { host } = showList({ threads: [WHOLE], drafts: list })
    await settled()

    host.querySelector('form')!.requestSubmit()
    await settled()

    expect(document.activeElement?.textContent).toBe('All comments')
  })

  it.each([
    [
      'on text',
      'Add a comment on the text',
      (list: ReturnType<typeof fakeDrafts>['list']) => list.start('on-some-text'),
    ],
    [
      'on the whole document',
      'Add a comment',
      () => {
        const box = document.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Add a comment"]',
        )!
        box.focus()
        box.value = 'Another thought'
        box.dispatchEvent(new Event('input'))
      },
    ],
  ])('stays in a comment %s started while the last one posts', async (_, box, start) => {
    const { list } = fakeDrafts([{ text: 'New words' }])
    const answer = Promise.withResolvers<string>()
    list.post = async (draft) => {
      draft.isSent = true
      const thread = await answer.promise
      list.discard(draft)

      return thread
    }

    const { host } = showList({ threads: [WHOLE], drafts: list })
    await settled()
    host.querySelector('form')!.requestSubmit()
    await settled()
    start(list)
    await settled()

    answer.resolve(WHOLE.name)
    await settled()

    expect(document.activeElement?.getAttribute('aria-label')).toBe(box)
  })

  it('leaves another thread open when a new comment reaches Drive', async () => {
    const { list } = fakeDrafts([{ text: 'New words' }], ['thread-9'])
    const { host, opened } = showList({ drafts: list, openThread: 'whole' })

    host.querySelector('form')!.requestSubmit()
    await settled()

    expect([openRows(host), opened]).toEqual([['whole'], []])
  })

  it('hands the writer back to the text when a new comment is sent, but not on a reply', async () => {
    const { list } = fakeDrafts([{ text: 'New words' }], ['thread-9'])
    const { host, sent } = showList({ drafts: list, threads: [ON_TEXT] })

    host.querySelector('form')!.requestSubmit()
    await settled()
    await click(rowButton(host, 'Is this right?'))
    const replyBox = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')!
    replyBox.value = 'A reply'
    replyBox.dispatchEvent(new Event('input'))
    await nextTick()
    replyBox.closest('form')!.requestSubmit()
    await settled()

    expect(sent).toEqual(['sent'])
  })

  it('discards a refused comment from its ⋯ only once confirmed, and offers no ⋯ while posting', async () => {
    const { list } = fakeDrafts([
      { text: 'On its way', isSent: true, isPosting: true },
      { text: 'Refused', isSent: true },
    ])
    const { host } = showList({ threads: [], drafts: list })
    function discard() {
      return host.querySelector<HTMLButtonElement>('[role="menuitem"]')!
    }

    for (const toggle of host.querySelectorAll<HTMLButtonElement>('li button[aria-expanded]')) {
      await click(toggle)
    }

    const shownMenus = menus(host)
    confirmed.answer = false
    await click(discard())
    await settled()
    const afterNo = rows(host).length
    confirmed.answer = true
    await click(discard())
    await settled()

    expect([shownMenus, confirmed.asked, afterNo, rows(host)]).toEqual([
      1,
      ['Discard this comment?', 'Discard this comment?'],
      2,
      [expect.stringMatching(/^Asha Rao \S.* On its way$/)],
    ])
  })

  it('opens a refused comment to all its words on a click, and clamps it on another', async () => {
    const anchor = 'on-the-quoted-words'
    const { list } = fakeDrafts([{ anchor, text: 'Refused', isSent: true }], [], {
      [anchor]: 'the quoted words',
    })
    const { host } = showList({ threads: [], drafts: list })

    function state() {
      const name = buttonNamed(host, 'Asha Rao')
      const words = [...host.querySelectorAll('li p')].find(
        (line) => line.textContent === 'Refused',
      )!
      return [name?.getAttribute('aria-expanded'), words.classList.contains('line-clamp-2')]
    }

    const atFirst = state()
    await click(buttonNamed(host, 'Asha Rao'))
    const opened = state()
    await click(buttonNamed(host, 'Asha Rao'))

    expect([rows(host), atFirst, opened, state()]).toEqual([
      ['Asha Rao Not posted · Retry the quoted words Refused'],
      ['false', true],
      ['true', false],
      ['false', true],
    ])
  })

  it('keeps unposted comments at the top of Open, and off Resolved', async () => {
    const { list } = fakeDrafts([
      { anchor: 'document', text: 'Still writing' },
      { text: 'Refused', isSent: true },
    ])
    const { host } = showList({ drafts: list })
    const underOpen = rows(host)

    await click(buttonNamed(host, 'Resolved 1'))

    expect([!!host.querySelector('textarea'), underOpen, rows(host)]).toEqual([
      true,
      [
        'Asha Rao Not posted · Retry Refused',
        expect.stringMatching(/^Ben Ito \S.* Looks good overall$/),
        expect.stringMatching(/^Asha Rao \S.* the words Is this right\? 2 replies · \S.*$/),
      ],
      [expect.stringMatching(/^Asha Rao .* gone Text deleted Fixed the title 1 reply · \S.*$/)],
    ])
  })
})
