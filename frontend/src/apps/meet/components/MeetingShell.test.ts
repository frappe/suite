import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

import MeetingShell from './MeetingShell.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    Button: defineComponent({
      inheritAttrs: false,
      props: { label: String },
      emits: ['click'],
      setup(props, { attrs, emit }) {
        return () => h('button', { ...attrs, onClick: () => emit('click') }, props.label)
      },
    }),
  }
})
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  return {
    useSession: () => ({ status: ref('authenticated') }),
  }
})
vi.mock('../utils/meetingLink', () => ({
  copyMeetingLink: vi.fn(),
  redirectToLogin: vi.fn(),
}))
vi.mock('./MeetingHeader.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['meetingId', 'meetingTitle'],
      setup:
        (_props: unknown, { slots }: { slots: { right?: () => unknown } }) =>
        () =>
          h('header', { 'data-meeting-header': '' }, [
            h('button', { 'data-header-button': '', type: 'button' }, 'Header action'),
            slots.right?.(),
          ]),
    },
  }
})

let app: App | null = null
let host: HTMLElement | null = null

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
})

describe('the meeting shell header', () => {
  it('keeps focus held when the header collapses with focus inside', async () => {
    const visible = ref(true)
    const held = ref(false)
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      setup: () => () =>
        h(
          MeetingShell,
          {
            meetingId: 'room-1',
            meetingTitle: 'Weekly',
            preview: false,
            headerVisible: visible.value,
            headerHeld: held.value,
            'onUpdate:headerHeld': (value: boolean) => {
              held.value = value
              if (value) visible.value = true
            },
          },
          { default: () => h('div') },
        ),
    })
    app.mount(host)
    await nextTick()
    const button = host.querySelector<HTMLButtonElement>('[data-header-button]')!
    button.focus()
    await nextTick()
    expect(held.value).toBe(true)

    visible.value = false
    await nextTick()

    expect(document.activeElement).toBe(button)
    expect(held.value).toBe(true)
  })
})
