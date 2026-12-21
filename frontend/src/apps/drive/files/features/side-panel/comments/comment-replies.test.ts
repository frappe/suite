import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { confirmed, errors } from './comment-list-fakes'
import {
  buttonNamed,
  click,
  letHandlersAttach,
  LONGEST,
  openRows,
  rowButton,
  rows,
  settled,
  showList,
  TOO_LONG,
  TOO_LONG_MESSAGE,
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

describe('replying in an open thread', () => {
  function replyBox() {
    return document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply"]')
  }

  async function type(text: string) {
    replyBox()!.value = text
    replyBox()!.dispatchEvent(new Event('input'))
    await nextTick()
  }

  async function press(options: KeyboardEventInit) {
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...options })
    await letHandlersAttach()
    replyBox()!.dispatchEvent(event)
    await settled()
    return event.defaultPrevented
  }

  it('puts the cursor on All comments in a thread opened from the list, and back on its row on leaving or Esc', async () => {
    const { host } = showList()

    await click(rowButton(host, 'Is this right?'))
    await nextTick()
    const inThread = document.activeElement?.textContent
    await click(buttonNamed(host, 'All comments'))
    await nextTick()
    const isBackOnRow = document.activeElement === rowButton(host, 'Is this right?')
    await click(rowButton(host, 'Is this right?'))
    await nextTick()
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    await settled()

    expect([
      inThread,
      isBackOnRow,
      document.activeElement === rowButton(host, 'Is this right?'),
    ]).toEqual(['All comments', true, true])
  })

  it('leaves the cursor where it was when the thread is opened from its text', async () => {
    showList({ openThread: 'on-text' })
    await settled()

    expect([replyBox(), document.activeElement === replyBox()]).toEqual([expect.anything(), false])
  })

  it('sends the reply on Enter and empties the box', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    await type('  Agreed ')
    const isKeptOutOfBox = await press({})

    expect([asked, replyBox()?.value, isKeptOutOfBox]).toEqual([
      ['reply on-text "Agreed"'],
      '',
      true,
    ])
  })

  function holdReplies() {
    const held = { release() {} }
    const heldReplies = new Promise<void>((resolve) => {
      held.release = resolve
    })
    function release() {
      held.release()
    }

    return { heldReplies, release }
  }

  it('empties the box and shows the reply at once, before Drive answers', async () => {
    const { heldReplies, release } = holdReplies()
    const { host, asked } = showList({ heldReplies })
    await click(rowButton(host, 'Is this right?'))
    await type('Agreed')

    await press({})
    await settled()
    const whileSending = [replyBox()?.value, rows(host).join(' ').includes('Agreed')]
    await type('One more thing')
    release()
    await settled()

    expect([asked, whileSending, replyBox()?.value]).toEqual([
      ['reply on-text "Agreed"'],
      ['', true],
      'One more thing',
    ])
  })

  it('sends nothing on Shift+Enter or while a word is being composed', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    await type('Agreed')
    const pressed = [
      await press({ shiftKey: true }),
      await press({ isComposing: true }),
      await press({ keyCode: 229 }),
    ]

    expect([asked, pressed]).toEqual([[], [false, false, false]])
  })

  it('sends nothing on Enter while the people list is open', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    await type('Ask @z')
    const isKeptOutOfBox = await press({})

    expect([asked, replyBox()?.value, isKeptOutOfBox]).toEqual([[], 'Ask @z', true])
  })

  it('sends one reply for two quick presses of Enter', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))
    await type('Agreed')

    const enter = { key: 'Enter', cancelable: true }
    await letHandlersAttach()
    replyBox()!.dispatchEvent(new KeyboardEvent('keydown', enter))
    replyBox()!.dispatchEvent(new KeyboardEvent('keydown', enter))
    await settled()

    expect(asked).toEqual(['reply on-text "Agreed"'])
  })

  it('keeps a refused reply in the thread, to send again under the same client id', async () => {
    const { host, asked, replyIds } = showList({ refusedReplies: 1 })
    await click(rowButton(host, 'Is this right?'))
    await type('Agreed')

    await press({})
    await settled()
    const box = replyBox()?.value
    const row = rows(host).join(' ')
    await click(buttonNamed(host, 'Retry'))
    await settled()

    const [first, second] = replyIds
    expect([box, asked, first === second, errors]).toEqual([
      '',
      ['reply on-text "Agreed"', 'reply on-text "Agreed"'],
      true,
      ['The reply was refused.'],
    ])
    expect(row).toContain('Agreed Not sent Retry Discard')
    expect(rows(host).join(' ')).not.toContain('Not sent')
  })

  it('drops a refused reply on Discard', async () => {
    const { host, asked } = showList({ refusedReplies: 1 })
    await click(rowButton(host, 'Is this right?'))
    await type('Agreed')

    await press({})
    await settled()
    await click(buttonNamed(host, 'Discard'))

    expect([asked, rows(host).join(' ').includes('Agreed')]).toEqual([
      ['reply on-text "Agreed"'],
      false,
    ])
  })

  it('gives a new reply of the same words its own client id once the last one is posted', async () => {
    const { host, replyIds } = showList()
    await click(rowButton(host, 'Is this right?'))
    await type('Agreed')
    await press({})

    await type('Agreed')
    await press({})

    const [first, second] = replyIds
    expect([replyIds.length, first === second]).toEqual([2, false])
  })

  it('sends no reply over the limit, keeping its words and saying why, but sends one at it', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    await type(TOO_LONG)
    await press({})
    const isKept = replyBox()?.value === TOO_LONG
    await type(LONGEST)
    await press({})

    expect([isKept, errors, asked.length, asked[0] === `reply on-text "${LONGEST}"`]).toEqual([
      true,
      [TOO_LONG_MESSAGE],
      1,
      true,
    ])
  })

  it('shows Reply only once there is text, and sends from it', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    const isShownEmpty = !!buttonNamed(host, 'Reply')
    await type('Agreed')
    await click(buttonNamed(host, 'Reply'))
    await settled()

    expect([isShownEmpty, asked]).toEqual([false, ['reply on-text "Agreed"']])
  })

  it('empties a half-typed reply on Discard only once confirmed', async () => {
    const { host } = showList()
    await click(rowButton(host, 'Is this right?'))
    await type('Half a reply')

    confirmed.answer = false
    await click(buttonNamed(host, 'Discard'))
    await settled()
    const kept = replyBox()?.value
    confirmed.answer = true
    await click(buttonNamed(host, 'Discard'))
    await settled()

    expect([confirmed.asked.length, kept, replyBox()?.value]).toEqual([2, 'Half a reply', ''])
  })

  it('keeps the thread open when Drive refuses to resolve it', async () => {
    const { host } = showList({ isRefusingResolve: true })
    await click(rowButton(host, 'Looks good overall'))

    await click(buttonNamed(host, 'Resolve'))
    await settled()

    expect(openRows(host)).toEqual(['whole'])
  })

  it('keeps a half-typed reply when another thread is opened and back', async () => {
    const { host } = showList()
    await click(rowButton(host, 'Is this right?'))
    await type('Half a reply')

    await click(buttonNamed(host, 'All comments'))
    await click(rowButton(host, 'Looks good overall'))
    const otherBox = replyBox()?.value
    await click(buttonNamed(host, 'All comments'))
    await click(rowButton(host, 'Is this right?'))

    expect([otherBox, replyBox()?.value]).toEqual(['', 'Half a reply'])
  })

  it('offers no reply box in a resolved thread', async () => {
    const { host } = showList()

    await click(buttonNamed(host, 'Resolved 1'))
    await click(rowButton(host, 'Fixed the title'))

    expect(replyBox()).toBeNull()
  })
})
