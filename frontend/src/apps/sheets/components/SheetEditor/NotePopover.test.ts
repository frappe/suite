import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import NotePopover from './NotePopover.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Textarea')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
}))

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  document.body.innerHTML = ''
})

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const THREAD = [
  { author: 'me@x', name: 'Me', text: 'First', ts: 1 },
  { author: 'you@x', name: 'You', text: 'Second', ts: 2 },
]

async function openNote(thread = THREAD, resolved = false) {
  const on = {
    onReply: vi.fn(),
    onResolve: vi.fn(),
    onDeleteReply: vi.fn(),
    onDeleteAll: vi.fn(),
    onClose: vi.fn(),
  }
  const draft = ref('')
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(NotePopover, {
        cell: { left: 100, top: 50, width: 80, height: 24 },
        thread,
        resolved,
        draft: draft.value,
        userId: 'me@x',
        time: () => 'now',
        'onUpdate:draft': (v: string) => (draft.value = v),
        ...on,
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await settle()
  return { ...on, draft }
}

const panel = () => document.querySelector<HTMLElement>('.sn-comment-panel')
const box = () => panel()!.querySelector<HTMLTextAreaElement>('textarea')!
const button = (label: string) =>
  [...panel()!.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
  )!

describe('NotePopover', () => {
  it('opens beside the cell with the note box focused', async () => {
    await openNote()
    expect(panel()).not.toBeNull()
    expect(document.activeElement).toBe(box())
    const anchor = document.querySelector<HTMLElement>('.sn-note-anchor')!
    expect([anchor.style.left, anchor.style.top, anchor.style.width]).toEqual([
      '100px',
      '50px',
      '80px',
    ])
  })

  it('shows the thread, and the delete button only on my own replies', async () => {
    await openNote()
    expect([...panel()!.querySelectorAll('.sn-comment-text')].map((el) => el.textContent)).toEqual([
      'First',
      'Second',
    ])
    expect(panel()!.querySelectorAll('button[aria-label="Delete reply"]')).toHaveLength(1)
  })

  it('adds the typed reply on Enter', async () => {
    const { onReply, draft } = await openNote()
    box().value = 'Third'
    box().dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(draft.value).toBe('Third')
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(onReply).toHaveBeenCalledTimes(1)
  })

  it('resolves, deletes a reply and deletes all from its buttons', async () => {
    const { onResolve, onDeleteReply, onDeleteAll } = await openNote()
    button('Mark resolved').click()
    button('Delete reply').click()
    button('Delete all').click()
    expect(onResolve).toHaveBeenCalledTimes(1)
    expect(onDeleteReply).toHaveBeenCalledWith(0)
    expect(onDeleteAll).toHaveBeenCalledTimes(1)
  })

  it('shows Resolved and offers Reopen on a resolved note', async () => {
    await openNote(THREAD, true)
    expect(panel()!.textContent).toContain('Resolved')
    expect(button('Reopen')).toBeTruthy()
  })

  it('offers Add note and no thread actions on a new note', async () => {
    await openNote([])
    expect(button('Add note')).toBeTruthy()
    expect(panel()!.querySelector('button[aria-label="Mark resolved"]')).toBeNull()
    expect(button('Add note').disabled).toBe(true)
  })

  it('closes on Escape and from its close button', async () => {
    const first = await openNote()
    box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(first.onClose).toHaveBeenCalled()
    cleanup?.()
    const second = await openNote()
    button('Close note').click()
    expect(second.onClose).toHaveBeenCalled()
  })

  it('stays open when focus moves outside it, as a closing menu hands focus back', async () => {
    const { onClose } = await openNote()
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    await settle()
    expect(onClose).not.toHaveBeenCalled()
    expect(panel()).not.toBeNull()
  })

  it('closes on a press outside it', async () => {
    const { onClose } = await openNote()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await settle()
    expect(onClose).toHaveBeenCalled()
  })
})
