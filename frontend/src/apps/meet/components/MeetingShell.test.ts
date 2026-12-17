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
      setup(props, { attrs, emit, slots }) {
        return () =>
          h('button', { ...attrs, onClick: () => emit('click') }, slots.default?.() ?? props.label)
      },
    }),
  }
})
const sessionState: { status: { value: string } | null } = vi.hoisted(() => ({ status: null }))
vi.mock('@/platform/session', async () => {
  const { ref } = await import('vue')
  const status = ref('authenticated')
  sessionState.status = status
  return {
    useSession: () => ({ status }),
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
  sessionState.status!.value = 'authenticated'
})

describe('the meeting shell header', () => {
  it('keeps focus held when the header collapses with focus inside', async () => {
    const visible = ref(true)
    const hidden = ref(false)
    const held = ref(false)
    const status = sessionState.status!
    host = document.createElement('div')
    document.body.append(host)
    app = createApp({
      setup: () => () =>
        h(
          MeetingShell,
          {
            meetingId: 'room-1',
            meetingTitle: 'Weekly',
            preview: true,
            hideHeader: hidden.value,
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
    const signIn = () =>
      [...host!.querySelectorAll('button')].find((el) => el.textContent === 'Sign in')
    expect(signIn()).toBeUndefined()
    status.value = 'loading'
    await nextTick()
    expect(signIn()).toBeUndefined()
    status.value = 'guest'
    await nextTick()
    expect(signIn()).toBeDefined()
    status.value = 'authenticated'
    await nextTick()

    const button = host.querySelector<HTMLButtonElement>('[data-header-button]')!
    button.focus()
    await nextTick()
    expect(held.value).toBe(true)

    visible.value = false
    await nextTick()

    expect(document.activeElement).toBe(button)
    expect(held.value).toBe(true)

    hidden.value = true
    await nextTick()
    expect(held.value).toBe(false)

    hidden.value = false
    visible.value = true
    await nextTick()
    const wrapper = host.querySelector<HTMLElement>('[data-meeting-component] > div')!
    wrapper.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()
    expect(held.value).toBe(true)
    hidden.value = true
    await nextTick()
    expect(held.value).toBe(false)
  })

  it('holds the header while hovered or focused, and releases it on focusout outside', async () => {
    const visible = ref(false)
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
    const wrapper = host.querySelector<HTMLElement>('[data-meeting-component] > div')!
    const first = wrapper.querySelector<HTMLButtonElement>('[data-header-button]')!

    wrapper.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()
    expect(held.value).toBe(true)
    wrapper.dispatchEvent(new MouseEvent('mouseleave'))
    await nextTick()
    expect(held.value).toBe(false)

    first.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(held.value).toBe(true)
    first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: wrapper }))
    await nextTick()
    expect(held.value).toBe(true)
    first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
    await nextTick()
    expect(held.value).toBe(false)
  })
})
