import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import PasswordStep from './PasswordStep.vue'

const server = vi.hoisted(() => ({ jmap: true, changePassword: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FormControl')),
}))
vi.mock('@/platform/feedback', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/platform/settings/ReauthDialog.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: { open: Boolean },
      emits: ['verified'],
      setup:
        (props, { emit }) =>
        () =>
          props.open ? h('button', { id: 'verify', onClick: () => emit('verified') }) : null,
    }),
  }
})
vi.mock('@/api', () => ({
  api: {
    suite: {
      account: { changePassword: 'changePassword' },
      security: { getStatus: 'getStatus' },
    },
    mail: { settings: { credentials: 'credentials', updateCredentials: 'updateCredentials' } },
  },
  client: { query: vi.fn() },
  useQuery: () => ({ data: { credentials: [], passkey_supported: true } }),
  useMutation: (method: string) => ({
    isPending: false,
    error: null,
    run: method === 'changePassword' ? server.changePassword : vi.fn(),
  }),
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ capabilities: ref({ jmap: server.jmap }), refresh: async () => {} }),
}))

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})
function mount() {
  const element = document.createElement('div')
  document.body.append(element)
  app = createApp(PasswordStep, { temporaryPassword: 'one-time-secret' }).use(translationPlugin)
  app.mount(element)
  return Array.from(element.querySelectorAll('input'), (input) => input.type)
}

it('asks a user with a Mail account for a backup email', () => {
  server.jmap = true
  expect(mount()).toEqual(['password', 'email'])
})

it('asks a user without a Mail account for a password only', () => {
  server.jmap = false
  expect(mount()).toEqual(['password'])
})

it('confirms who an enrolled user is, then changes the password they typed', async () => {
  server.jmap = false
  server.changePassword
    .mockRejectedValueOnce(
      new TransportError({ type: 'FreshProofRequired', status: 401, message: 'Confirm it’s you' }),
    )
    .mockResolvedValueOnce('/home')
  mount()
  const input = document.querySelector<HTMLInputElement>('input')!
  input.value = 'harbor-Sunrise-77'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await vi.waitFor(() => expect(document.querySelector('#verify')).not.toBeNull())

  document.querySelector<HTMLButtonElement>('#verify')!.click()

  await vi.waitFor(() => expect(server.changePassword).toHaveBeenCalledTimes(2))
  expect(server.changePassword).toHaveBeenLastCalledWith({
    old_password: 'one-time-secret',
    new_password: 'harbor-Sunrise-77',
  })
})
