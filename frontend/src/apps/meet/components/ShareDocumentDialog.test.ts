import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

import { TransportError } from '@/platform/transport'

import type { ContentShareController } from '../composables/useContentShare'
import ShareDocumentDialog from './ShareDocumentDialog.vue'

const feedback: {
  confirmed: boolean
  asked: number
  lastMessage: string
  errors: string[]
  pickOptions: null | { doctypes?: readonly string[] }
} = vi.hoisted(() => ({
  confirmed: true,
  asked: 0,
  lastMessage: '',
  errors: new Array<string>(),
  pickOptions: null,
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Dialog: {
      props: ['open'],
      setup(_props: unknown, { slots }: { slots: { default?: () => unknown } }) {
        return () => h('div', { role: 'dialog' }, slots.default?.())
      },
    },
    Button: {
      props: ['label', 'loading', 'disabled', 'variant', 'iconLeft'],
      emits: ['click'],
      setup(
        props: { label: string },
        { emit, attrs }: { emit: (e: 'click') => void; attrs: object },
      ) {
        return () => h('button', { ...attrs, onClick: () => emit('click') }, props.label)
      },
    },
  }
})
vi.mock('@/apps/drive', () => ({
  useDriveDialogs: () => ({
    pickFile: async (options: { doctypes?: readonly string[] }) => {
      feedback.pickOptions = options
      return null
    },
  }),
}))
vi.mock('@/platform/feedback', () => ({
  confirm: async (options: { message?: string }) => {
    feedback.asked += 1
    feedback.lastMessage = options.message ?? ''
    return feedback.confirmed
  },
  refusalText: (_error: unknown, fallback: string) => fallback,
  toast: { error: (text: string) => feedback.errors.push(text) },
}))

let app: App | null = null

afterEach(() => {
  app?.unmount()
  app = null
  Object.assign(feedback, {
    confirmed: true,
    asked: 0,
    lastMessage: '',
    errors: [],
    pickOptions: null,
  })
})

function opened(startNew: ContentShareController['startNew']) {
  const open = ref(true)
  const root = document.createElement('div')
  app = createApp({
    render: () =>
      h(ShareDocumentDialog, {
        controller: fromPartial<ContentShareController>({ startNew }),
        open: open.value,
        'onUpdate:open': (value: boolean) => (open.value = value),
      }),
  })
  app.mount(root)
  const button = (label: string) =>
    [...root.querySelectorAll('button')].find((b) => b.textContent === label)!
  return { root, open, button }
}

const settle = async () => {
  for (let tick = 0; tick < 5; tick++) await nextTick()
}

describe('sharing a document into a call', () => {
  it('asks before replacing what someone else shares, and replaces only when told to', async () => {
    const calls: boolean[] = []
    const startNew = vi.fn(async (_type: string, _role: string, replace = false) => {
      calls.push(replace)
      if (!replace) {
        throw new TransportError({
          type: 'ContentShareActive',
          message: 'Request failed',
          status: 409,
        })
      }
    })
    const { open, button } = opened(startNew)

    button('Document').click()
    await settle()

    expect([calls, feedback.asked, open.value]).toEqual([[false, true], 1, false])
    expect(feedback.lastMessage).toBe(
      'This will stop sharing the current file for everyone in the call.',
    )
  })

  it('keeps the dialog open and shares nothing when the person declines to replace', async () => {
    feedback.confirmed = false
    const startNew = vi.fn(async () => {
      throw new TransportError({ type: 'ContentShareActive', message: 'busy', status: 409 })
    })
    const { open, button } = opened(startNew)

    button('Whiteboard').click()
    await settle()

    expect([startNew.mock.calls.length, open.value, feedback.errors]).toEqual([1, true, []])
  })

  it('tells the sharer guests only view, while Can edit is chosen', async () => {
    const { root, button } = opened(vi.fn())
    expect(root.textContent).toContain('Guests in the call can view but not edit.')

    button('Can view').click()
    await settle()
    expect(root.textContent).not.toContain('Guests in the call can view but not edit.')
  })
})

describe('choosing a document from Drive', () => {
  it('lists only the document types a call can share', async () => {
    const { button } = opened(vi.fn())

    button('Choose from Drive…').click()
    await settle()

    expect(feedback.pickOptions?.doctypes).toEqual([
      'Writer Document',
      'Sheet',
      'Presentation',
      'Drawing',
    ])
  })
})
