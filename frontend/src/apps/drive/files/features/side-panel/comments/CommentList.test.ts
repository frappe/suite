import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import type { DocumentThread } from '@/apps/drive'

import { toasts } from './comment-list-fakes'
import {
  buttonNamed,
  click,
  comment,
  DONE,
  fakeDrafts,
  mounted,
  ON_TEXT,
  openRows,
  pressedTab,
  rowButton,
  rows,
  setMounted,
  settled,
  showList,
  WHOLE,
} from './comment-list-fixtures'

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

describe('the comments list', () => {
  it('shows each open thread on one row: who, where, when, the first comment and the replies', () => {
    const { host } = showList()

    expect(rows(host)).toEqual([
      expect.stringMatching(/^Ben Ito \S.* Looks good overall$/),
      expect.stringMatching(/^Asha Rao \S.* the words Is this right\? 2 replies · \S.*$/),
    ])
  })

  it('shows open threads under Open, and only resolved ones under Resolved', async () => {
    const { host } = showList()
    const atFirst = [pressedTab(host), rows(host).length]

    await click(buttonNamed(host, 'Resolved 1'))

    expect([atFirst, pressedTab(host), rows(host)]).toEqual([
      ['Open 2', 2],
      'Resolved 1',
      [expect.stringMatching(/^Asha Rao \S.* gone Text deleted Fixed the title 1 reply · \S.*$/)],
    ])
  })

  it('shows under For you the open threads one started, replied in or is mentioned in', async () => {
    const replied = fromPartial<DocumentThread>({
      name: 'replied',
      resolved: false,
      comments: [comment('c7', 'Ben Ito', 'Which date?'), comment('c8', 'Asha Rao', 'Friday')],
    })
    const mentioned = fromPartial<DocumentThread>({
      name: 'mentioned',
      resolved: false,
      comments: [{ ...comment('c9', 'Ben Ito', 'Can @[Asha Rao] check?'), mentions: ['Asha Rao'] }],
    })
    const { host } = showList({ threads: [ON_TEXT, WHOLE, DONE, replied, mentioned] })

    await click(buttonNamed(host, 'For you 3'))
    const shown = rows(host).map((row) => {
      const [question] = row.match(/Is this right|Which date|Can/) ?? []
      return question
    })
    await click(rowButton(host, 'Which date?'))

    expect([shown, host.textContent?.includes('2 of 3')]).toEqual([
      expect.arrayContaining(['Is this right', 'Which date', 'Can']),
      true,
    ])
    expect(shown).toHaveLength(3)
  })

  it('moves to Open for a thread opened from its text that is not under For you', async () => {
    const { host, shown } = showList()
    await click(buttonNamed(host, 'For you 1'))

    shown.value = 'whole'
    await settled()
    const inThread = [openRows(host), host.textContent?.includes('1 of 2')]
    await click(buttonNamed(host, 'All comments'))

    expect([inThread, pressedTab(host)]).toEqual([[['whole'], true], 'Open 2'])
  })

  it('opens one thread at a time, and goes back to the list on All comments or Esc', async () => {
    const { host } = showList()
    const seen: string[][] = []

    await click(rowButton(host, 'Looks good overall'))
    seen.push(openRows(host))
    await click(buttonNamed(host, 'All comments'))
    seen.push(openRows(host))
    await click(rowButton(host, 'Is this right?'))
    seen.push(openRows(host))
    host.firstElementChild!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    seen.push(openRows(host))

    expect(seen).toEqual([['whole'], [], ['on-text'], []])
  })

  it('closes the open thread once another tab deletes it, without moving focus to another row', async () => {
    const { host, opened, listed } = showList()

    await click(rowButton(host, 'Is this right?'))
    host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')!.focus()
    listed.value = [WHOLE, DONE]
    await settled()

    expect([opened, document.activeElement?.closest('li[data-thread]') ?? null]).toEqual([
      ['on-text', null],
      null,
    ])
  })

  it('closes the open thread once another tab resolves it', async () => {
    const { host, opened, listed } = showList()

    await click(rowButton(host, 'Is this right?'))
    listed.value = [{ ...ON_TEXT, resolved: true }, WHOLE, DONE]
    await nextTick()

    expect([opened, pressedTab(host)]).toEqual([['on-text', null], 'Open 1'])
  })

  it('keeps open a thread the list has not caught up with yet', async () => {
    const { opened, listed } = showList({ openThread: 'just-posted' })

    listed.value = [ON_TEXT, WHOLE]
    await nextTick()

    expect(opened).toEqual([])
  })

  it('shows an open thread’s quote and every reply', async () => {
    const { host } = showList()

    await click(rowButton(host, 'Is this right?'))
    const text = host.querySelector('[data-open-thread]')!.textContent

    expect([text, text?.includes('2 replies')]).toEqual([
      expect.stringMatching(/the words.*Is this right\?.*Ben Ito.*Yes.*Asha Rao.*Thanks/s),
      false,
    ])
  })
})

describe('an empty list and a reader who can’t comment', () => {
  it('says how to start a comment when nothing is open', () => {
    const { host } = showList({ threads: [DONE] })

    expect(host.textContent).toContain(
      'No open comments. Select text and press Comment, or add one below.',
    )
  })

  it('offers a reader no top line, reply, resolve or delete, open or resolved', async () => {
    const { host } = showList({ canComment: false, threads: [ON_TEXT, DONE] })
    function extras() {
      const labels = [...host.querySelectorAll('button')].map(
        (button) => button.textContent?.trim() || button.getAttribute('aria-label'),
      )
      return [host.querySelector('textarea'), labels]
    }

    await click(rowButton(host, 'Is this right?'))
    const inOpen = extras()
    await click(buttonNamed(host, 'All comments'))
    await click(buttonNamed(host, 'Resolved 1'))
    await click(rowButton(host, 'Fixed the title'))

    expect([inOpen, extras()]).toEqual([
      [null, ['All comments', 'Close panel']],
      [null, ['All comments', 'Close panel']],
    ])
  })

  it('says only to add one below when the comments can’t be on text', () => {
    const drafts = { ...fakeDrafts().list, isWholeDocumentOnly: true }
    const { host } = showList({ threads: [DONE], drafts })

    expect(host.textContent).toContain('No open comments. Add one below.')
  })

  it('says when nothing is under For you or Resolved', async () => {
    const { host } = showList({ threads: [WHOLE] })
    await click(buttonNamed(host, 'For you 0'))
    const forYou = host.querySelector('p')?.textContent
    await click(buttonNamed(host, 'Resolved 0'))

    expect([forYou, host.querySelector('p')?.textContent]).toEqual([
      'No open comments for you.',
      'No resolved comments.',
    ])
  })

  it('tells a reader only that nothing is open', () => {
    const { host } = showList({ canComment: false, threads: [] })

    expect(host.querySelector('p')?.textContent).toBe('No open comments.')
  })
})

describe('the list and the editor', () => {
  function point(host: Element, text: string, event: 'mouseenter' | 'mouseleave') {
    rowButton(host, text).parentElement!.dispatchEvent(new MouseEvent(event))
  }

  it('lights a thread’s text while its row is pointed at, and clears it after or once the row opens', async () => {
    const { host, lit } = showList()

    point(host, 'Is this right?', 'mouseenter')
    point(host, 'Is this right?', 'mouseleave')
    point(host, 'Is this right?', 'mouseenter')
    await click(rowButton(host, 'Is this right?'))
    await click(buttonNamed(host, 'All comments'))

    expect(lit).toEqual(['on-text', null, 'on-text', null])
  })

  it('moves to Resolved behind a resolved thread opened from its text', async () => {
    const { host } = showList({ openThread: 'done' })
    await settled()

    const shown = openRows(host)
    await click(buttonNamed(host, 'All comments'))
    expect([shown, pressedTab(host)]).toEqual([['done'], 'Resolved 1'])
  })

  it('leaves no thread open or text lit once the panel closes', async () => {
    const { host, opened, lit } = showList()
    point(host, 'Looks good overall', 'mouseenter')
    await click(rowButton(host, 'Is this right?'))

    mounted!.unmount()
    setMounted(null)

    expect([opened, lit]).toEqual([
      ['on-text', null],
      ['whole', null],
    ])
  })
})

describe('threads changed since last opened', () => {
  function unreadRows(host: Element) {
    return rows(host).filter((row) => row.includes('Unread'))
  }

  function withReply(thread: DocumentThread) {
    const reply = { ...comment('c9', 'Ben Ito', 'One more'), modified: '2026-10-02 09:00:00' }
    return fromPartial<DocumentThread>({ ...thread, comments: [...thread.comments, reply] })
  }

  it('dots a row changed since, open or resolved, and clears it once opened, never dotting drafts', async () => {
    const { list } = fakeDrafts([{ text: 'Refused', isSent: true }])
    const { host, listed } = showList({ drafts: list })
    const atFirst = unreadRows(host)

    listed.value = [ON_TEXT, withReply(WHOLE), withReply(DONE)]
    await nextTick()
    const changed = unreadRows(host)
    await click(rowButton(host, 'Looks good overall'))
    await click(buttonNamed(host, 'All comments'))
    const opened = unreadRows(host)
    await click(buttonNamed(host, 'Resolved 1'))
    const resolved = unreadRows(host)

    expect([atFirst, changed, opened, resolved]).toEqual([
      [],
      [expect.stringMatching(/^Ben Ito \S.* Unread Looks good overall 1 reply · \S.*$/)],
      [],
      [
        expect.stringMatching(
          /^Asha Rao \S.* Unread gone Text deleted Fixed the title 2 replies · \S.*$/,
        ),
      ],
    ])
  })

  it('leaves a thread one resolves or reopens oneself unmarked', async () => {
    const { host } = showList()
    await click(rowButton(host, 'Looks good overall'))

    await click(buttonNamed(host, 'Resolve'))
    await settled()
    await click(buttonNamed(host, 'Resolved 2'))
    const afterResolve = [rows(host).length, unreadRows(host)]
    toasts[0].action.onClick()
    await settled()

    expect([afterResolve, rows(host).length, unreadRows(host)]).toEqual([[2, []], 1, []])
  })
})

describe('people a comment mentions', () => {
  const ASKING = fromPartial<DocumentThread>({
    ...WHOLE,
    comments: [
      { ...comment('c8', 'Asha Rao', 'Ask @[ben@x.com] or @[ghost]'), mentions: ['ben@x.com'] },
    ],
  })

  it('names the people Drive found mentioned, in the row and the open thread, and leaves the rest as written', async () => {
    const { host } = showList({ threads: [ASKING] })
    const closed = rows(host)

    await click(rowButton(host, 'Ask'))

    expect([closed, rows(host)]).toEqual([
      [expect.stringMatching(/Ask @Ben Roy or @\[ghost\]$/)],
      [expect.stringMatching(/Ask @Ben Roy or @\[ghost\]/)],
    ])
  })

  it('names a person Drive found mentioned whatever the case of their token', () => {
    const { host } = showList({
      threads: [
        fromPartial<DocumentThread>({
          ...WHOLE,
          comments: [
            {
              ...comment('c9', 'Asha Rao', 'Ask @[BEN@x.com] or @[ghost]'),
              mentions: ['ben@x.com'],
            },
          ],
        }),
      ],
    })

    expect(rows(host)).toEqual([expect.stringMatching(/Ask @Ben Roy or @\[ghost\]$/)])
  })

  it('names them the same in comments posting and not posted, closed and open', async () => {
    const { list } = fakeDrafts([
      { text: 'Ask @[ben@x.com]', isSent: true, isPosting: true },
      { text: 'Ask @[ben@x.com]', isSent: true },
    ])
    const { host } = showList({ threads: [], drafts: list })
    const POSTING = expect.stringMatching(/^Asha Rao \S.* Ask @Ben Roy$/)
    const closed = rows(host)

    const [, notPosted] = [...host.querySelectorAll('button')].filter(
      (button) => button.textContent?.trim() === 'Asha Rao',
    )
    await click(notPosted)

    expect([closed, rows(host)]).toEqual([
      [POSTING, 'Asha Rao Not posted · Retry Ask @Ben Roy'],
      [POSTING, 'Asha Rao Not posted · Retry Ask @Ben Roy'],
    ])
  })
})

describe('a comment kept from the old Drive', () => {
  const PHOTO = { full_name: 'Asha Rao', user_image: '/asha.png' }
  const KEPT = fromPartial<DocumentThread>({
    ...WHOLE,
    comments: [
      { ...comment('c9', 'Asha Rao', 'From 2023'), author_name: 'Old Name', person: PHOTO },
      { ...comment('c10', 'Asha Rao', 'Also 2023'), author_name: 'Other Name', person: PHOTO },
    ],
  })

  function avatars(host: Element) {
    return [...host.querySelectorAll('[data-open-thread] :is([data-avatar], [data-initials])')].map(
      (avatar) => {
        if (avatar.hasAttribute('data-initials')) {
          return ['initials', avatar.getAttribute('data-initials')]
        }

        return [avatar.getAttribute('data-avatar'), avatar.getAttribute('data-image')]
      },
    )
  }

  it('names the old commenter, with their initials and no photo', async () => {
    const { host } = showList({ threads: [KEPT] })
    const closed = rows(host)

    await click(rowButton(host, 'From 2023'))

    expect([closed, rows(host), avatars(host)]).toEqual([
      [expect.stringMatching(/^Old Name .*From 2023/)],
      [
        expect.stringMatching(/^Old Name .*From 2023/),
        expect.stringMatching(/^Other Name .*Also 2023/),
      ],
      [
        ['initials', 'ON'],
        ['initials', 'ON'],
      ],
    ])
  })

  it('names the person and shows their photo when no old name is kept', async () => {
    const SIGNED = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [
        comment('c11', 'Asha Rao', 'Now'),
        {
          ...comment('c12', 'Ben Ito', 'Later'),
          person: { full_name: 'Ben Ito', user_image: '/ben.png' },
        },
      ],
    })
    const { host } = showList({ threads: [SIGNED] })

    await click(rowButton(host, 'Now'))

    expect([rows(host), avatars(host)]).toEqual([
      [expect.stringMatching(/^Asha Rao .*Now/), expect.stringMatching(/^Ben Ito .*Later/)],
      [
        ['initials', 'AR'],
        ['Ben Ito', '/ben.png'],
      ],
    ])
  })

  it('names the person and shows their photo when the old name is blank', async () => {
    const BLANK = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [
        { ...comment('c13', 'Asha Rao', 'Then'), author_name: ' ' },
        {
          ...comment('c14', 'Ben Ito', 'After'),
          author_name: '  ',
          person: { full_name: 'Ben Ito', user_image: '/ben.png' },
        },
      ],
    })
    const { host } = showList({ threads: [BLANK] })

    await click(rowButton(host, 'Then'))

    expect([rows(host), avatars(host)]).toEqual([
      [expect.stringMatching(/^Asha Rao .*Then/), expect.stringMatching(/^Ben Ito .*After/)],
      [
        ['initials', 'AR'],
        ['Ben Ito', '/ben.png'],
      ],
    ])
  })
})

describe('a comment an agent wrote', () => {
  it('names the agent, then the person, with no path, under the person’s own initials', async () => {
    const BY_AGENTS = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [
        { ...comment('c15', 'Asha Rao', 'Drafted'), agent: { via: 'MCP', name: 'Claude' } },
        { ...comment('c16', 'Ben Ito', 'Checked'), agent: { via: 'API', name: null } },
      ],
    })
    const { host } = showList({ threads: [BY_AGENTS] })

    await click(rowButton(host, 'Drafted'))
    const initials = [...host.querySelectorAll('[data-open-thread] [data-initials]')].map(
      (avatar) => avatar.getAttribute('data-initials'),
    )

    expect([rows(host), initials]).toEqual([
      [
        expect.stringMatching(/^Claude for Asha Rao .*Drafted/),
        expect.stringMatching(/^Agent for Ben Ito .*Checked/),
      ],
      ['AR', 'BI'],
    ])
    expect(rows(host).join(' ')).not.toContain('via')
  })
})
