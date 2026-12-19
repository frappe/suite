import { fromPartial } from '@total-typescript/shoehorn'
import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref } from 'vue'

import ChatPanel from './ChatPanel.vue'

vi.mock('./ChatReactionPicker.vue', () => ({ default: { render: () => null } }))
vi.mock('./CreatePollModal.vue', () => ({ default: { render: () => null } }))
vi.mock('./PollMessageCard.vue', () => ({ default: { render: () => null } }))
vi.mock('./MeetAvatar.vue', () => ({ default: { render: () => null } }))
vi.mock('frappe-ui', () => ({
  Textarea: defineComponent({
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props, { emit, expose }) {
      const field = ref<HTMLTextAreaElement>()
      expose({ focus: () => field.value?.focus() })
      return () =>
        h('textarea', {
          ref: field,
          value: props.modelValue,
          onInput: () => emit('update:modelValue', field.value?.value),
        })
    },
  }),
  Button: defineComponent({
    props: ['label'],
    setup:
      (props, { slots }) =>
      () =>
        h('button', { 'aria-label': props.label }, slots.default?.()),
  }),
  Dropdown: { render: () => null },
}))

let cleanup: () => void
afterEach(() => {
  cleanup?.()
  vi.restoreAllMocks()
})
it.each([false, true])(
  'focuses on opening and reopening without stealing focus on messages or other updates (initially open: %s)',
  async (initiallyOpen) => {
    const focus = vi.spyOn(HTMLTextAreaElement.prototype, 'focus')
    const props = reactive({
      open: initiallyOpen,
      userName: 'Alex',
      messages: fromPartial<
        {
          id: string
          user_id: string
          user_name: string
          message: string
          timestamp: string
        }[]
      >([]),
    })
    const root = document.createElement('div')
    const elsewhere = document.createElement('button')
    document.body.append(root, elsewhere)
    const app = createApp({ setup: () => () => h(ChatPanel, props) })
    app.use(createPinia())
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
      elsewhere.remove()
    }
    if (initiallyOpen) {
      await nextTick()
      expect(document.activeElement).toBe(root.querySelector('textarea'))
    } else elsewhere.focus()
    props.open = true
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(root.querySelector('textarea'))
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
    elsewhere.focus()
    props.messages.push({
      id: 'new',
      user_id: 'other',
      user_name: 'Other',
      message: 'Hello',
      timestamp: new Date().toISOString(),
    })
    props.userName = 'Updated'
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(elsewhere)
    props.open = false
    await nextTick()
    props.open = true
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(root.querySelector('textarea'))
  },
)

it('follows the bottom through toolbar resizes unless reading earlier messages', async () => {
  let resize = () => {}
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  const root = document.createElement('div')
  const app = createApp({
    render: () =>
      h(ChatPanel, {
        open: true,
        sendMessage: vi.fn(),
        setReaction: vi.fn(),
        reactionsByMessage: {},
      }),
  })
  app.use(createPinia()).mount(root)
  cleanup = () => {
    app.unmount()
    vi.unstubAllGlobals()
  }
  await nextTick()
  await nextTick()
  const list = root.querySelector<HTMLElement>('.overflow-y-auto')
  if (!list) throw new Error('Missing chat timeline')
  let height = 400
  let top = 600
  Object.defineProperties(list, {
    clientHeight: { get: () => height },
    scrollHeight: { value: 1000 },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top = Math.min(1000 - height, value)
      },
    },
  })
  list.dispatchEvent(new Event('scroll'))
  height = 340
  resize()
  expect(list.scrollTop).toBe(660)
  list.scrollTop = 220
  list.dispatchEvent(new Event('scroll'))
  height = 400
  resize()
  expect(list.scrollTop).toBe(220)
})

it('sends a reply to the selected message and jumps from its quote to the original bubble', async () => {
  const sendMessage = vi.fn().mockResolvedValue(true)
  const editMessage = vi.fn().mockResolvedValue(true)
  const original = {
    id: 'original',
    messageId: 'original',
    user_id: 'other',
    user_name: 'Beth',
    message: 'Can we move the review?',
    timestamp: '2026-11-25T14:00:00Z',
  }
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(ChatPanel, {
        open: true,
        userId: 'me',
        messages: [
          original,
          {
            ...original,
            id: 'reply',
            messageId: 'reply',
            user_id: 'me',
            user_name: 'Alex',
            message: 'Yes, 2 pm works.',
            replyTo: { messageId: 'original', fromName: 'Beth', message: original.message },
          },
        ],
        isHost: true,
        editMessage,
        sendMessage,
        setReaction: vi.fn(),
        reactionsByMessage: {},
      }),
  })
  app.use(createPinia()).mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
    vi.unstubAllGlobals()
  }

  root
    .querySelector<HTMLButtonElement>('[data-message-id="original"] [aria-label="Reply"]')
    ?.click()
  await nextTick()
  expect(root.textContent).toContain('Replying to Beth')

  const textarea = root.querySelector('textarea')
  if (!textarea) throw new Error('Expected the chat composer to be available')
  textarea.value = 'I will send an invite.'
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
  root.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }))
  expect(sendMessage).toHaveBeenCalledWith('I will send an invite.', 'original')
  await nextTick()
  await nextTick()
  expect(root.textContent).not.toContain('Replying to Beth')

  expect(root.querySelector('[data-message-id="original"] [aria-label="Edit message"]')).toBeNull()
  const reply = root.querySelector('[data-message-id="reply"]')
  const actions = Array.from(reply?.querySelectorAll('.chat-message-actions button') ?? [])
  expect(actions.slice(-3).map((button) => button.getAttribute('aria-label'))).toEqual([
    'Reply',
    'Edit message',
    'Pin message',
  ])
  reply?.querySelector<HTMLButtonElement>('[aria-label="Edit message"]')?.click()
  await nextTick()
  const editor = reply?.querySelector('textarea')
  expect(editor?.value).toBe('Yes, 2 pm works.')
  if (!editor) throw new Error('Missing editor')
  editor.value = '3 pm works.'
  editor.dispatchEvent(new Event('input'))
  await nextTick()
  reply?.querySelector<HTMLButtonElement>('[aria-label="Save"]')?.click()
  expect(editMessage).toHaveBeenCalledWith('reply', '3 pm works.')
  expect(sendMessage).toHaveBeenCalledTimes(1)

  vi.stubGlobal('CSS', { escape: (id: string) => id })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const row = root.querySelector('[data-message-id="original"]')
  if (!row) throw new Error('Expected the original message to be visible')
  const scrollIntoView = vi.fn()
  Object.assign(row, { scrollIntoView })
  root.querySelector<HTMLButtonElement>('[data-message-id="reply"] .chat-quote')?.click()
  await nextTick()
  expect(document.activeElement).toBe(row)
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
  expect(
    row.querySelector('.chat-message-bubble')?.classList.contains('chat-message-highlighted'),
  ).toBe(true)
})

it('uses the latest emoji query and inserts the selected suggestion without sending', async () => {
  const sendMessage = vi.fn()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    render: () =>
      h(ChatPanel, {
        open: true,
        sendMessage,
        setReaction: vi.fn(),
        reactionsByMessage: {},
      }),
  })
  app.use(createPinia()).mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }

  const textarea = root.querySelector('textarea')
  if (!textarea) throw new Error('Expected the chat composer to be available')
  for (const value of [':fire', ':thumbsup']) {
    textarea.value = value
    textarea.setSelectionRange(value.length, value.length)
    textarea.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await vi.waitFor(() => {
    expect(root.querySelector('[role="option"]')?.textContent).toContain('thumbsup')
  })
  textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
  await nextTick()
  expect(textarea.value).toBe('👍')
  expect(sendMessage).not.toHaveBeenCalled()
})
