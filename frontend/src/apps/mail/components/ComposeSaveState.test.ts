import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

import type { SaveState } from '@/apps/mail/composables/useComposeMail'
import { translationPlugin } from '@/platform/translation'

import ComposeSaveState from './ComposeSaveState.vue'

vi.mock('@/apps/mail/utils/datetime', () => ({ formatMessageTime: () => '3:41 PM' }))
vi.mock('frappe-ui', async () => {
  const { defineComponent } = await import('vue')
  return {
    usePortalTarget: () => 'body',
    Tooltip: defineComponent({
      props: { text: { type: String, default: '' }, disabled: Boolean },
      setup:
        (props, { slots }) =>
        () =>
          h('div', { title: props.disabled ? undefined : props.text }, slots.default?.()),
    }),
  }
})

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  apps.splice(0).forEach((app) => app.unmount())
})

const show = ({ brief = false } = {}) => {
  const state = reactive<SaveState>({
    status: 'idle',
    isFailing: false,
    isCopyKept: false,
    isInDrafts: false,
  })
  const el = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(ComposeSaveState, { state: { ...state }, brief }) })
  app.use(translationPlugin).mount(el)
  apps.push(app)
  const reads = async (change: Partial<SaveState>) => {
    Object.assign(state, change)
    await nextTick()
    return el.textContent?.trim()
  }
  return {
    reads,
    tappable: () => el.querySelector('button'),
    details: () => el.querySelector('[title]')?.getAttribute('title'),
  }
}

describe('how a draft stands', () => {
  it('says nothing while saves go through, nor for one that failed and is about to be tried again', async () => {
    const { reads } = show()
    expect(await reads({ status: 'saving' })).toBe('')
    expect(await reads({ status: 'saved' })).toBe('')
    expect(await reads({ status: 'failed', failure: { kind: 'unavailable' } })).toBe('')
  })

  it('says it is still trying, or offline, with nothing to click', async () => {
    const { reads, tappable } = show()
    const failing = { status: 'failed', isFailing: true, isCopyKept: true } as const
    expect(await reads({ ...failing, failure: { kind: 'unavailable' } })).toBe(
      'Not saved · Kept on this device',
    )
    expect(await reads({ failure: { kind: 'unavailable', cause: 'server' } })).toBe(
      'Server down · Kept on this device',
    )
    expect(await reads({ failure: { kind: 'unavailable', cause: 'connection' } })).toBe(
      'No connection · Kept on this device',
    )
    expect(await reads({ failure: { kind: 'offline' } })).toBe('Offline · Kept on this device')
    expect(tappable()).toBeNull()
  })

  it('adds when it was last saved on hover, and never repeats what it already says', async () => {
    const { reads, details } = show()
    const offline = { status: 'failed', isFailing: true, isCopyKept: true } as const
    await reads({ ...offline, failure: { kind: 'offline' } })
    expect(details()).toBe('Not saved to Drafts yet')
    await reads({ isInDrafts: true, lastSavedAt: '2026-12-30T10:11:00Z' })
    expect(details()).toBe('Last saved 3:41 PM')

    const reply = show({ brief: true })
    const short = {
      ...offline,
      failure: { kind: 'unavailable', cause: 'server' },
      lastSavedAt: 'then',
    } as const
    expect(await reply.reads(short)).toBe('Server down')
    expect(reply.details()).toBe('Kept on this device · Last saved 3:41 PM')
  })

  it('says a refused draft is not saved, and why when clicked', async () => {
    const { reads, tappable } = show()
    const failure = { kind: 'refused', message: 'Too large' } as const
    expect(await reads({ status: 'failed', isFailing: true, failure })).toBe('Not saved')
    expect(document.body.textContent).not.toContain('Too large')
    tappable()?.click()
    await vi.waitFor(() => expect(document.body.textContent).toContain('Too large'))
  })
})
