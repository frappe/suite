import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { translationPlugin } from '@/platform/translation'

import { routes } from '../routes'

const { createContact } = vi.hoisted(() => ({
  createContact: vi.fn(async () => 'new-contact'),
}))

vi.mock('@/api', async () => {
  const { reactive } = await import('vue')
  return {
    api: {
      mail: {
        account: { get: 'get-account' },
        addressBooks: { list: 'list-books' },
        contacts: { list: 'list-contacts', create: 'create-contact', delete: 'delete-contacts' },
      },
    },
    useQuery: (endpoint: string, input: () => false | { account: string }) =>
      reactive({
        get data() {
          if (endpoint === 'get-account')
            return {
              accounts: [
                { id: 'personal', in_mail: true, is_personal: true },
                { id: 'support', in_mail: true, is_personal: false },
              ],
            }
          const params = input()
          return params ? [{ id: params.account + '-book', _name: 'Contacts', default: 1 }] : []
        },
        refetch: async () => {},
      }),
    useInfiniteQuery: () => ({ rows: [] }),
    useMutation: (endpoint: string) => ({
      run: endpoint === 'create-contact' ? createContact : vi.fn(),
    }),
  }
})

vi.mock('frappe-ui', () => ({
  Button: { template: '<button />' },
  Dialog: {
    props: ['actions', 'open'],
    template: `
      <form v-if="open" @submit.prevent="actions[0].onClick">
        <slot />
        <button :disabled="actions[0].disabled">{{ actions[0].label }}</button>
      </form>
    `,
  },
  FormControl: {
    props: ['label', 'modelValue'],
    emits: ['update:modelValue'],
    template: `
      <label>{{ label }}
        <input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />
      </label>
    `,
  },
  MultiSelect: { template: '<div />' },
  toast: { success: vi.fn() },
  usePageMeta: vi.fn(),
}))
vi.mock('frappe-ui/experimental', () => {
  const empty = { render: () => null }
  return {
    Icon: empty,
    ListView: empty,
    ListHeader: empty,
    ListRows: empty,
    ListEmptyState: empty,
    ListSelectBanner: empty,
  }
})
vi.mock('@/platform/dashboard', () => ({
  DashboardLayout: {
    props: ['buttonLabel', 'buttonAction'],
    template: '<button @click="buttonAction">{{ buttonLabel }}</button>',
  },
}))
vi.mock('@/apps/people/components/AppSidebar.vue', () => ({ default: { render: () => null } }))
vi.mock('@/apps/people/pages/ContactView.vue', () => ({ default: { render: () => null } }))

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  localStorage.removeItem('mail-account-id')
})

it('creates a contact in the account selected by a same-list navigation', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/people', children: routes }],
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(RouterView).use(createPinia()).use(translationPlugin)
  cleanup = () => {
    app.unmount()
    host.remove()
  }

  await router.push('/people/account/personal/contacts')
  app.use(router).mount(host)
  await router.push('/people/account/support/contacts')

  function button(label: string) {
    const element = Array.from(host.querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === label,
    )
    if (!element) throw new Error(`Missing ${label} button`)
    return element
  }

  button('Add Contact').click()
  await nextTick()
  const label = Array.from(host.querySelectorAll('label')).find(
    (candidate) => candidate.textContent?.trim() === 'Name',
  )
  const name = label?.control
  if (!(name instanceof HTMLInputElement)) throw new Error('Missing Name input')
  name.value = 'Morgan Example'
  name.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  const save = button('Save')
  expect(save.disabled).toBe(false)
  save.click()

  await vi.waitFor(() =>
    expect(createContact).toHaveBeenCalledWith(
      expect.objectContaining({
        account: 'support',
        address_book_ids: ['support-book'],
        full_name: 'Morgan Example',
      }),
    ),
  )
})
