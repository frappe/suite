import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import FrappeConnectDialog from './FrappeConnectDialog.vue'

interface Account {
  available: boolean
  site_url: string | null
  site_user: string | null
}

interface AccountQuery {
  data?: Account
}

const account = vi.hoisted((): AccountQuery => ({}))
const connect = vi.hoisted(() => vi.fn())

vi.mock('@/platform/frappe-account', () => ({
  useFrappeAccount: () => ({ account, connectedAs: { value: account.data?.site_user ?? null } }),
  useFrappeConnect: () => ({ connect, connecting: { isPending: false } }),
}))
vi.mock('frappe-ui', () => ({
  Button: defineComponent({
    props: { label: { type: String, default: '' } },
    emits: ['click'],
    setup(props, { emit }) {
      return () => h('button', { onClick: () => emit('click') }, props.label)
    },
  }),
}))
vi.mock('@/platform/feedback/AdaptiveDialog.vue', () => ({
  default: defineComponent({
    props: { open: Boolean, title: String, message: String },
    emits: ['update:open'],
    setup(props, { emit, slots }) {
      return () =>
        props.open &&
        h('dialog', [
          h('p', props.message),
          h('button', { onClick: () => emit('update:open', false) }, 'Close'),
          slots.actions?.(),
        ])
    },
  }),
}))

const mounted: (() => void)[] = []
afterEach(() => {
  mounted.splice(0).forEach((unmount) => unmount())
  localStorage.clear()
})

function prompt() {
  const root = document.createElement('div')
  const app = createApp({ setup: () => () => h(FrappeConnectDialog) })
  app.mount(root)
  mounted.push(() => app.unmount())
  return root
}

const press = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll('button')].find((button) => button.textContent === label)!.click()

const notConnected = { available: true, site_url: 'https://frappe.io', site_user: null }

describe('FrappeConnectDialog', () => {
  it('asks someone who could connect and has not, once in a browser, whatever they answer', async () => {
    account.data = notConnected
    const first = prompt()
    expect(first.textContent).toContain('See your holidays and leave in Calendar.')

    press(first, 'Not now')
    await nextTick()
    expect(first.textContent).toBe('')
    expect(prompt().textContent).toBe('')

    localStorage.clear()
    const closed = prompt()
    press(closed, 'Close')
    await nextTick()
    expect(prompt().textContent).toBe('')

    localStorage.clear()
    press(prompt(), 'Connect')
    await nextTick()
    expect(connect).toHaveBeenCalledOnce()
    expect(prompt().textContent).toBe('')
  })

  it('never asks someone already connected, or where nobody can connect', () => {
    account.data = { ...notConnected, site_user: 'me@frappe.io' }
    expect(prompt().textContent).toBe('')
    account.data = { available: false, site_url: null, site_user: null }
    expect(prompt().textContent).toBe('')
  })
})
