import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import type { DocumentThread } from '@/apps/drive'
import { requireTestElement } from '@/platform/testing/dom'

import { confirmed, errors, me, warnings } from './comment-list-fakes'
import {
  buttonNamed,
  click,
  comment,
  labelled,
  letHandlersAttach,
  LONGEST,
  mounted,
  ON_TEXT,
  openRows,
  rowButton,
  rows,
  settled,
  showList,
  TOO_LONG,
  TOO_LONG_MESSAGE,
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

describe('editing and deleting a comment', () => {
  function menus(host: Element) {
    return host.querySelectorAll('button[aria-label="More comment actions"]').length
  }

  function alwaysShown(host: Element) {
    return [...host.querySelectorAll('button[aria-label="More comment actions"]')].filter(
      (button) => !button.closest('.invisible'),
    ).length
  }

  function editBox() {
    return document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit comment"]')
  }

  async function type(text: string) {
    editBox()!.value = text
    editBox()!.dispatchEvent(new Event('input'))
    await nextTick()
  }

  async function openMenu(host: Element, text: string) {
    const owner = [...host.querySelectorAll('[data-open-thread] li')].find(
      (element) => element.querySelector(':scope > p:not(.flex)')?.textContent?.trim() === text,
    )!
    await click(labelled(owner, 'More comment actions'))
    return [...owner.querySelectorAll('[role="menuitem"]')]
  }

  async function pick(host: Element, text: string, item: string) {
    const option = (await openMenu(host, text)).find((element) => element.textContent === item)
    await click(requireTestElement(option, HTMLElement))
    await nextTick()
  }

  async function save() {
    editBox()!.closest('form')!.requestSubmit()
    await settled()
  }

  it('offers ⋯ on comments, listed or in an open thread, to their author and to someone who can share', async () => {
    const seen: number[] = []
    for (const options of [{ canShare: false }, {}, { canComment: false }]) {
      const { host } = showList({ threads: [ON_TEXT], ...options })
      seen.push(menus(host))
      await click(rowButton(host, 'Is this right?'))
      seen.push(menus(host))
      mounted?.unmount()
      document.body.replaceChildren()
    }

    expect(seen).toEqual([1, 2, 1, 3, 0, 0])
  })

  it('offers someone who can share only Delete on another’s comment, and deletes it', async () => {
    const { host, asked } = showList({ threads: [ON_TEXT] })
    await click(rowButton(host, 'Is this right?'))

    const items = await openMenu(host, 'Yes')
    const offered = items.map((item) => item.textContent)
    confirmed.answer = true
    await click(requireTestElement(items.at(-1), HTMLElement))
    await settled()

    expect([offered, asked]).toEqual([['Delete'], ['remove c2']])
  })

  it('names the author above every comment in an open thread', async () => {
    const { host } = showList({ threads: [ON_TEXT] })

    await click(rowButton(host, 'Is this right?'))
    const authorLines = [...host.querySelectorAll('[data-open-thread] li > p.flex')]

    expect(authorLines.map((line) => line.textContent?.trim())).toEqual([
      expect.stringMatching(/^Asha Rao/),
      expect.stringMatching(/^Ben Ito/),
      expect.stringMatching(/^Asha Rao/),
    ])
  })

  it('shows each person by their initials, as the people in the header show them', async () => {
    const { host } = showList({ threads: [ON_TEXT] })

    await click(rowButton(host, 'Is this right?'))
    const initials = [...host.querySelectorAll('[data-open-thread] [data-initials]')].map(
      (avatar) => avatar.getAttribute('data-initials'),
    )

    expect(initials).toEqual(['AR', 'BI', 'AR'])
  })

  it('offers a guest no ⋯, even on comments made as a guest', async () => {
    me.id = 'Guest'
    const byGuest = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [comment('c9', 'Guest', 'From a guest')],
    })
    const { host } = showList({ threads: [byGuest], canShare: false })

    await click(rowButton(host, 'From a guest'))

    expect(menus(host)).toBe(0)
  })

  it('edits a comment in place, with the cursor in it, and saves the new words', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    await pick(host, 'Is this right?', 'Edit')
    const opened = [editBox()?.value, document.activeElement === editBox()]
    await type(' Is this still right? ')
    await save()

    expect([opened, asked, editBox()]).toEqual([
      ['Is this right?', true],
      ['edit c1 "Is this still right?"'],
      null,
    ])
  })

  it('opens the thread to edit from a row’s ⋯, with the words and the cursor in the box', async () => {
    const { host, opened } = showList()
    const row = rowButton(host, 'Is this right?').closest('li')!

    await click(labelled(row, 'More comment actions'))
    const edit = [...row.querySelectorAll('[role="menuitem"]')].find(
      (element) => element.textContent === 'Edit',
    )
    await click(requireTestElement(edit, HTMLElement))
    await settled()

    expect([opened, editBox()?.value, document.activeElement === editBox()]).toEqual([
      ['on-text'],
      'Is this right?',
      true,
    ])
  })

  it('keeps a half-done edit when another thread is opened, changes, and back', async () => {
    const { host, listed } = showList()
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Thanks', 'Edit')
    await type('Changed my mind')

    await click(buttonNamed(host, 'All comments'))
    await click(rowButton(host, 'Looks good overall'))
    const otherBox = editBox()
    listed.value = [ON_TEXT, { ...WHOLE, comments: [...WHOLE.comments] }]
    await nextTick()
    await click(buttonNamed(host, 'All comments'))
    await click(rowButton(host, 'Is this right?'))

    expect([otherBox, editBox()?.value, warnings]).toEqual([null, 'Changed my mind', []])
  })

  it('keeps a half-done edit when Edit on its row’s ⋯ brings it back', async () => {
    const { host } = showList()
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Is this right?', 'Edit')
    await type('Changed my mind')

    await click(buttonNamed(host, 'All comments'))
    const row = rowButton(host, 'Is this right?').closest('li')!
    await click(labelled(row, 'More comment actions'))
    const edit = [...row.querySelectorAll('[role="menuitem"]')].find(
      (element) => element.textContent === 'Edit',
    )
    await click(requireTestElement(edit, HTMLElement))
    await settled()

    expect(editBox()?.value).toBe('Changed my mind')
  })

  it('cancels an edit on Esc, sending nothing and keeping the thread open', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Thanks', 'Edit')
    await type('Changed my mind')

    await letHandlersAttach()
    editBox()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()

    expect([asked, editBox(), openRows(host), host.textContent]).toEqual([
      [],
      null,
      ['on-text'],
      expect.stringContaining('Thanks'),
    ])
  })

  it('hides ⋯ on the comment being edited, and Cancel closes the box sending nothing', async () => {
    const { host, asked } = showList({ threads: [ON_TEXT], canShare: false })
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Thanks', 'Edit')
    await type('Changed my mind')

    const whileEditing = menus(host)
    await click(buttonNamed(host, 'Cancel')!)

    expect([whileEditing, asked, editBox(), menus(host)]).toEqual([1, [], null, 2])
  })

  it('hides a reply’s ⋯ again until pointed at once an edit picked from it is saved or cancelled', async () => {
    const { host } = showList({ threads: [ON_TEXT] })
    await click(rowButton(host, 'Is this right?'))

    await pick(host, 'Thanks', 'Edit')
    await type('Thanks again')
    await save()
    const afterSave = alwaysShown(host)
    await pick(host, 'Is this right?', 'Edit')
    await click(buttonNamed(host, 'Cancel'))

    expect([afterSave, alwaysShown(host)]).toEqual([0, 0])
  })

  it('sends nothing for an unchanged comment, and can’t save an empty one', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Is this right?', 'Edit')

    await type('')
    const isSaveOff = buttonNamed(host, 'Save')!.disabled
    await type('Is this right?')
    await save()

    expect([isSaveOff, asked, editBox()]).toEqual([true, [], null])
  })

  it('shows the people a comment mentions by name to edit, and saves them as mentions', async () => {
    const asking = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [
        { ...comment('c8', 'Asha Rao', 'Ask @[ben@x.com] or @[ghost]'), mentions: ['ben@x.com'] },
      ],
    })
    const { host, asked } = showList({ threads: [asking] })
    await click(rowButton(host, 'Ask'))

    await pick(host, 'Ask @Ben Roy or @[ghost]', 'Edit')
    const opened = editBox()?.value
    await type(`${opened} now`)
    await save()

    expect([opened, asked]).toEqual([
      'Ask @Ben Roy or @[ghost]',
      ['edit c8 "Ask @[ben@x.com] or @[ghost] now"'],
    ])
  })

  it('names a mentioned person to edit whatever the case of their mention, and saves the mention as stored', async () => {
    const asking = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [
        { ...comment('c8', 'Asha Rao', 'Ask @[BEN@x.com] or @[ghost]'), mentions: ['ben@x.com'] },
      ],
    })
    const { host, asked } = showList({ threads: [asking] })
    await click(rowButton(host, 'Ask'))

    await pick(host, 'Ask @Ben Roy or @[ghost]', 'Edit')
    const opened = editBox()?.value
    await type(`${opened} now`)
    await save()

    expect([opened, asked]).toEqual([
      'Ask @Ben Roy or @[ghost]',
      ['edit c8 "Ask @[BEN@x.com] or @[ghost] now"'],
    ])
  })

  it('brings back the box with its words, and says why, when the edit is refused', async () => {
    const { host, asked } = showList({ isRefusingEdit: true })
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Is this right?', 'Edit')

    await type('Reworded')
    await save()
    await settled()

    expect([asked, editBox()?.value, errors]).toEqual([
      ['edit c1 "Reworded"'],
      'Reworded',
      ['The comment was not saved.'],
    ])
  })

  it('brings an open thread back, still open, when deleting its only comment is refused', async () => {
    const mine = fromPartial<DocumentThread>({
      ...WHOLE,
      comments: [comment('c4', 'Asha Rao', 'Looks good overall')],
    })
    const { host } = showList({ threads: [mine], isRefusingRemove: true })
    await click(rowButton(host, 'Looks good overall'))

    await pick(host, 'Looks good overall', 'Delete')
    await settled()

    expect([openRows(host), errors]).toEqual([['whole'], ['The comment was not deleted.']])
  })

  it('saves no edit over the limit, keeping the box and words and saying why, but saves one at it', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))
    await pick(host, 'Is this right?', 'Edit')

    await type(TOO_LONG)
    await save()
    const isKept = editBox()?.value === TOO_LONG
    await type(LONGEST)
    await save()

    expect([isKept, errors, asked.length, asked[0] === `edit c1 "${LONGEST}"`]).toEqual([
      true,
      [TOO_LONG_MESSAGE],
      1,
      true,
    ])
  })

  it('asks before deleting a comment, and deletes only once confirmed', async () => {
    const { host, asked } = showList()
    await click(rowButton(host, 'Is this right?'))

    confirmed.answer = false
    await pick(host, 'Thanks', 'Delete')
    await settled()
    confirmed.answer = true
    await pick(host, 'Thanks', 'Delete')
    await settled()

    expect([confirmed.asked, asked]).toEqual([
      ['Delete this comment?', 'Delete this comment?'],
      ['remove c3'],
    ])
  })

  it('leads the row with the first reply once the first comment is deleted', async () => {
    const { host, listed } = showList()

    listed.value = [{ ...ON_TEXT, comments: ON_TEXT.comments.slice(1) }, WHOLE]
    await nextTick()

    const [, reply] = rows(host)
    expect(reply).toMatch(/^Ben Ito \S.* Yes 1 reply · \S.*$/)
  })
})

describe('an edit while someone else changes the comment', () => {
  function editBox() {
    return document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit comment"]')
  }

  async function startEditing(options = {}) {
    const list = showList(options)
    await click(rowButton(list.host, 'Is this right?'))
    const menu = requireTestElement(list.host.querySelector('li [role="menuitem"]'), HTMLElement)
    await click(menu)
    editBox()!.value = 'Mine'
    editBox()!.dispatchEvent(new Event('input'))
    await nextTick()
    return list
  }

  it('keeps my words when another tab edits it, and my save wins', async () => {
    const { asked, listed } = await startEditing()
    const theirs = { ...ON_TEXT.comments[0], content: 'Theirs' }

    listed.value = [{ ...ON_TEXT, comments: [theirs, ...ON_TEXT.comments.slice(1)] }, WHOLE]
    await nextTick()
    const kept = editBox()?.value
    editBox()!.closest('form')!.requestSubmit()
    await settled()

    expect([kept, asked]).toEqual(['Mine', ['edit c1 "Mine"']])
  })

  it('keeps the box when the save is refused because it was deleted before the list knew', async () => {
    const { asked } = await startEditing({ isRefusingEdit: true })

    editBox()!.closest('form')!.requestSubmit()
    await settled()

    expect([asked, editBox()?.value, warnings]).toEqual([['edit c1 "Mine"'], 'Mine', []])
  })

  it('closes the box and says once that the edit wasn’t saved when the list shows it deleted', async () => {
    const { listed } = await startEditing()

    listed.value = [{ ...ON_TEXT, comments: ON_TEXT.comments.slice(1) }, WHOLE]
    await nextTick()
    listed.value = [{ ...ON_TEXT, comments: ON_TEXT.comments.slice(2) }]
    await nextTick()

    expect([editBox(), warnings]).toEqual([
      null,
      ["This comment was deleted, so your edit wasn't saved"],
    ])
  })

  it('says the edit wasn’t saved on coming back to a thread whose comment was deleted meanwhile', async () => {
    const { host, listed } = await startEditing()
    await click(buttonNamed(host, 'All comments'))

    listed.value = [{ ...ON_TEXT, comments: ON_TEXT.comments.slice(1) }, WHOLE]
    await nextTick()
    await click(rowButton(host, 'Yes'))

    expect([editBox(), warnings]).toEqual([
      null,
      ["This comment was deleted, so your edit wasn't saved"],
    ])
  })

  it('says nothing when the list changes but the comment being edited is still there', async () => {
    const { listed } = await startEditing()

    listed.value = [ON_TEXT]
    await nextTick()

    expect([editBox()?.value, warnings]).toEqual(['Mine', []])
  })
})
