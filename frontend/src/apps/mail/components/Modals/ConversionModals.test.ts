import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref, type Component } from 'vue'

import { createApiClient } from '@/platform/server-state'
import { requireTestElement } from '@/platform/testing/dom'
import { createTransport } from '@/platform/transport'

import ConvertAccountToGroupModal from './ConvertAccountToGroupModal.vue'
import ConvertGroupToAccountModal from './ConvertGroupToAccountModal.vue'

vi.mock('frappe-ui', () => ({
  Button: defineComponent({
    props: ['label'],
    setup: (props) => () => h('button', props.label),
  }),
  Dialog: defineComponent({
    props: ['open', 'actions'],
    setup:
      (props, { slots }) =>
      () =>
        props.open
          ? h('div', { role: 'dialog' }, [
              slots.default?.(),
              ...fromPartial<{ label: string; onClick: () => void }[]>(props.actions).map(
                (action) => h('button', { onClick: action.onClick }, action.label),
              ),
            ])
          : null,
  }),
  ErrorMessage: defineComponent({
    props: ['message'],
    setup: (props) => () => (props.message ? h('p', { role: 'alert' }, props.message) : null),
  }),
  FormControl: defineComponent({
    props: ['modelValue', 'label'],
    emits: ['update:modelValue'],
    setup:
      (props, { emit }) =>
      () =>
        h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) =>
            emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value),
        }),
  }),
}))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('@/apps/mail/utils', () => ({ raiseToast: vi.fn() }))
const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const engine = vi.hoisted(() => ({
  current: fromPartial<ReturnType<typeof createApiClient> | undefined>(undefined),
}))
vi.mock('@/api', async (original) => ({
  ...(await original<typeof import('@/api')>()),
  useMutation: fromPartial<typeof import('@/api').useMutation>(
    (...args: Parameters<typeof import('@/api').useMutation>) =>
      engine.current!.useMutation(...args),
  ),
}))

const fetcher = vi.fn<typeof fetch>()
let cleanup: (() => void) | undefined
beforeEach(() => {
  fetcher.mockReset()
  push.mockReset()
  engine.current = createApiClient(
    { mail: () => import('@/apps/mail/client/policy').then((module) => module.registration) },
    { transport: createTransport({ fetch: fetcher }), feedback: vi.fn() },
  )
})
afterEach(() => {
  cleanup?.()
  engine.current?.dispose()
})

async function openDialog(modal: Component, props: Record<string, string>) {
  const root = document.createElement('div')
  document.body.append(root)
  const show = ref(false)
  const app = createApp({
    setup: () => () =>
      h(modal, {
        ...props,
        modelValue: show.value,
        'onUpdate:modelValue': (value: boolean) => (show.value = value),
      }),
  })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  show.value = true
  await nextTick()
  return { root, show }
}

function fill(root: HTMLElement, label: string, value: string) {
  const control = root.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
  control.value = value
  control.dispatchEvent(new Event('input'))
}

function click(root: HTMLElement, label: string) {
  Array.from(root.querySelectorAll('button'))
    .find((button) => button.textContent === label)!
    .click()
}

function answer(outcome: Record<string, unknown>) {
  fetcher.mockResolvedValue(
    new Response(
      JSON.stringify({
        message: { user: '', error: null, temporary_password: null, expires_at: null, ...outcome },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  )
}

const sentBody = () =>
  fromPartial<Record<string, unknown>>(JSON.parse(String(fetcher.mock.calls[0]![1]!.body)))
const alertText = (root: HTMLElement) => root.querySelector('[role="alert"]')?.textContent

describe('Convert a group to an account', () => {
  const open = () => openDialog(ConvertGroupToAccountModal, { groupId: 'support@northwind.test' })

  it('asks for a first name before the group is touched', async () => {
    const { root } = await open()
    click(root, 'Convert to account')
    await nextTick()

    expect(fetcher).not.toHaveBeenCalled()
    expect(alertText(root)).toContain('first name')
  })

  it('shows the temporary password once, then opens the new account', async () => {
    answer({
      success: true,
      user: 'support@northwind.test',
      status: 'Password change required',
      temporary_password: 'Temp-1234',
    })
    const { root } = await open()
    fill(root, 'First name', 'Support')
    click(root, 'Convert to account')

    await vi.waitFor(() =>
      expect(
        root.querySelector<HTMLInputElement>('[aria-label="Temporary password"]'),
      ).toBeTruthy(),
    )
    expect(sentBody()).toEqual({
      group_id: 'support@northwind.test',
      first_name: 'Support',
      last_name: null,
    })
    expect(push).not.toHaveBeenCalled()
    click(root, 'I have saved it securely')
    await nextTick()
    expect(push).toHaveBeenCalledWith({
      name: 'mail-account',
      params: { accountId: 'support@northwind.test' },
    })
  })

  it('sends the admin to Invitations when the group is gone and setup failed', async () => {
    answer({ success: false, status: 'Setup failed', error: 'Account setup failed: no storage.' })
    const { root, show } = await open()
    fill(root, 'First name', 'Support')
    click(root, 'Convert to account')

    await vi.waitFor(() => expect(alertText(root)).toBe('Account setup failed: no storage.'))
    expect(Array.from(root.querySelectorAll('button'), (button) => button.textContent)).toEqual([])
    show.value = false
    await nextTick()
    expect(push).toHaveBeenCalledWith({ name: 'admin-invitations' })
  })
})

describe('Convert an account to a group', () => {
  const open = () =>
    openDialog(ConvertAccountToGroupModal, {
      memberId: 'user-1',
      address: 'support@northwind.test',
    })

  it('sends the typed address and opens the new group', async () => {
    answer({ success: true, user: 'user-1', status: 'Deleted' })
    const { root } = await open()
    fill(root, 'Type the account address', 'support@northwind.test')
    click(root, 'Convert to group')

    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith({
        name: 'mail-group',
        params: { groupId: 'support@northwind.test' },
      }),
    )
    expect(sentBody()).toEqual({ member_id: 'user-1', confirmation: 'support@northwind.test' })
  })

  it('keeps a deletion that failed in the dialog to retry', async () => {
    answer({ success: false, user: 'user-1', status: 'Deletion failed', error: 'Retry deletion.' })
    const { root, show } = await open()
    fill(root, 'Type the account address', 'support@northwind.test')
    click(root, 'Convert to group')

    await vi.waitFor(() => expect(alertText(root)).toBe('Retry deletion.'))
    expect(root.querySelector('[aria-label="Type the account address"]')).toBeTruthy()
    show.value = false
    await nextTick()
    expect(push).not.toHaveBeenCalled()
  })

  it('leaves for Users once the account is gone but the group was not created', async () => {
    answer({ success: false, user: 'user-1', status: 'Deleted', error: 'Add it from Groups.' })
    const { root, show } = await open()
    fill(root, 'Type the account address', 'support@northwind.test')
    click(root, 'Convert to group')

    await vi.waitFor(() => expect(alertText(root)).toBe('Add it from Groups.'))
    expect(root.querySelector('[aria-label="Type the account address"]')).toBeNull()
    show.value = false
    await nextTick()
    expect(push).toHaveBeenCalledWith({ name: 'mail-accounts' })
  })
})
