import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'

import { openSettings, settingsSection } from '@/platform/settings'
import { requireTestElement } from '@/platform/testing/dom'
import { TransportError } from '@/platform/transport'

import MailAdvancedSettings from './MailAdvancedSettings.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const state = vi.hoisted(() => ({
  servers: [{ protocol: 'IMAP', hostname: 'mail.example.com', port: 993 }],
  directory: true,
  asked: new Set<string>(),
  save: vi.fn(),
  change: vi.fn(),
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ accountId: 'personal', userResource: { data: { api_key: '' } } }),
}))
vi.mock('@/apps/mail/utils', () => ({ raiseToast: vi.fn(), copyToClipBoard: vi.fn() }))
vi.mock('@/platform/settings/ReauthDialog.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: { open: Boolean },
      emits: ['verified', 'update:open'],
      setup:
        (props, { emit }) =>
        () =>
          props.open
            ? h('button', {
                id: 'verify',
                onClick: () => {
                  emit('update:open', false)
                  emit('verified')
                },
              })
            : null,
    }),
  }
})
vi.mock('./PushSubscriptionSettings.vue', () => ({ default: { render: () => null } }))
vi.mock('./AutomationSettings.vue', () => ({ default: { render: () => null } }))
vi.mock('@/apps/mail/components/CredentialList.vue', () => ({ default: { render: () => null } }))
vi.mock('@/platform/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/platform/session')>()),
  useSession: () => ({ user: { value: { is_mail_directory_configured: state.directory } } }),
}))
vi.mock('@/api', async () => {
  const { api } = await import('@/apps/mail/client/generated')
  return {
    api: {
      mail: api,
      suite: {
        account: { generateKeys: { id: 'generate_keys' } },
        security: {
          getStatus: { id: 'status' },
          beginReauthWebAuthn: { id: 'begin_reauth_webauthn' },
          reauthVerify: { id: 'reauth_verify' },
          loginConfig: { id: 'login_config' },
        },
      },
    },
    useQuery: (reference: { id: string }) => {
      state.asked.add(reference.id)
      if (reference.id !== 'credentials') {
        return reactive({ data: state.servers })
      }

      return reactive({
        data: { username: 'maya', has_password: true },
        refetch: async () => {},
      })
    },
    useMutation: () => {
      const result = reactive({
        error: fromPartial<Error | null>(null),
        isPending: false,
        run: async (input: unknown) => {
          try {
            await state.save(input)
          } catch (error) {
            result.error = fromPartial<Error>(error)
            throw error
          }
        },
      })
      return result
    },
    client: {
      mutation: (reference: { id: string }, input: unknown) => state.change(reference.id, input),
    },
  }
})
vi.mock('frappe-ui', () => ({
  useDismissOnBack: () => {},
  Badge: { render: () => null },
  Tooltip: { render: () => null },
  SettingsHeader: { render: () => null },
  SettingsBody: defineComponent({
    setup(_, { slots }) {
      return () => h('main', slots.default?.())
    },
  }),
  Button: defineComponent({
    props: { label: { type: String, default: '' } },
    setup(props) {
      return () => h('button', props.label)
    },
  }),
  Dialog: defineComponent({
    props: { open: Boolean, title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => {
        if (!props.open) {
          return null
        }

        return h('dialog', { 'aria-label': props.title }, slots.default?.())
      }
    },
  }),
  ErrorMessage: defineComponent({
    props: { message: { type: String, default: '' } },
    setup(props) {
      return () => h('p', props.message)
    },
  }),
  FormControl: defineComponent({
    props: { modelValue: { type: String, default: '' }, label: { type: String, default: '' } },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () =>
        h('input', {
          'aria-label': props.label,
          value: props.modelValue,
          onInput: (event: Event) =>
            emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value),
        })
    },
  }),
  SettingsRow: defineComponent({
    props: { title: { type: String, default: '' } },
    setup(props, { slots }) {
      return () => h('section', [props.title, slots.default?.()])
    },
  }),
}))

let app: ReturnType<typeof createApp>
function mount() {
  const root = document.createElement('div')
  app = createApp(MailAdvancedSettings)
  app.config.globalProperties.__ = (text: string) => text
  app.config.errorHandler = vi.fn()
  app.mount(root)
  return root
}

function rowButton(root: HTMLElement, title: string) {
  const row = Array.from(root.querySelectorAll('section')).find((section) =>
    section.textContent.startsWith(title),
  )
  return requireTestElement(row?.querySelector('button'), HTMLButtonElement)
}

async function openLoginDetails(root: HTMLElement) {
  rowButton(root, 'Login details').click()
  await nextTick()
  return requireTestElement(root.querySelector('dialog'), HTMLElement)
}

async function saveNewUsername(dialog: HTMLElement) {
  const username = requireTestElement(
    dialog.querySelector('input[aria-label="Username"]'),
    HTMLInputElement,
  )
  username.value = 'maya.k'
  username.dispatchEvent(new Event('input'))
  await nextTick()
  const save = Array.from(dialog.querySelectorAll('button')).find(
    (button) => button.textContent === 'Save',
  )
  requireTestElement(save, HTMLButtonElement).click()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  window.__ = (text: string) => text
  state.servers = [{ protocol: 'IMAP', hostname: 'mail.example.com', port: 993 }]
  state.directory = true
  state.asked.clear()
  state.save.mockReset().mockResolvedValue(undefined)
  state.change.mockReset().mockResolvedValue(undefined)
  settingsSection.value = undefined
})
afterEach(() => app.unmount())

it('leaves out Mail client setup on a site that gives no servers', () => {
  state.servers = []
  const root = mount()
  expect(root.textContent).not.toContain('Mail client setup')
  expect(root.textContent).toContain('API access')
})
it('offers app passwords and Mail API keys only on a site connected to a Mailroom', () => {
  expect(mount().textContent).toContain('App passwords')
  app.unmount()

  state.directory = false
  const root = mount()
  expect(root.textContent).not.toContain('App passwords')
  expect(root.textContent).not.toContain('Mail API keys')
})
it('opens App passwords from the password hint in Mail client setup', async () => {
  openSettings('mail.advanced', 'client-setup')
  const root = mount()
  const dialog = requireTestElement(root.querySelector('dialog'), HTMLElement)
  const create = Array.from(dialog.querySelectorAll('button')).find(
    (button) => button.textContent === 'Create an app password',
  )
  requireTestElement(create, HTMLButtonElement).click()
  await nextTick()
  const open = Array.from(root.querySelectorAll('dialog'), (shown) =>
    shown.getAttribute('aria-label'),
  )
  expect(open).toEqual(['App passwords'])
})
it('reads credentials when Login details opens and closes it after saving', async () => {
  const root = mount()
  expect(root.querySelector('dialog')).toBeNull()
  expect(state.asked.has('credentials')).toBe(false)

  const dialog = await openLoginDetails(root)
  expect(dialog.getAttribute('aria-label')).toBe('Login details')
  expect(state.asked.has('credentials')).toBe(true)

  await saveNewUsername(dialog)
  expect(state.save).toHaveBeenCalledWith({ username: 'maya.k', backup_email: null })
  expect(root.querySelector('dialog')).toBeNull()
})
it('keeps Login details open, with the reason, when the save is refused', async () => {
  state.save.mockRejectedValue(new Error('Wrong app password'))
  const root = mount()
  await saveNewUsername(await openLoginDetails(root))
  expect(root.querySelector('dialog')?.textContent).toContain('Wrong app password')
})
it('confirms who the user is before retrying a save that needs fresh proof', async () => {
  state.save
    .mockRejectedValueOnce(
      new TransportError({
        type: 'FreshProofRequired',
        status: 403,
        message: 'Confirm your identity',
      }),
    )
    .mockResolvedValueOnce(undefined)
  const root = mount()
  await saveNewUsername(await openLoginDetails(root))
  await vi.waitFor(() => expect(root.querySelector('#verify')).not.toBeNull())

  root.querySelector<HTMLButtonElement>('#verify')!.click()

  await vi.waitFor(() => expect(root.querySelector('dialog')).toBeNull())
  expect(state.save).toHaveBeenCalledTimes(2)
  expect(state.save).toHaveBeenLastCalledWith({ username: 'maya.k', backup_email: null })
})
it.each([
  ['login-details', 'Login details'],
  ['client-setup', 'Mail client setup'],
  ['api-access', 'API access'],
  ['app-passwords', 'App passwords'],
  ['mail-api-keys', 'Mail API keys'],
  ['rules', 'Rules'],
] as const)('opens %s when Settings is opened on it', (section, title) => {
  openSettings('mail.advanced', section)
  expect(mount().querySelector('dialog')?.getAttribute('aria-label')).toBe(title)
})
