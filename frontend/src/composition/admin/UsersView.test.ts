import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { loadMailAdminUsers } from '@/apps/mail'
import { translationPlugin } from '@/platform/translation'

import UsersView from './UsersView.vue'

vi.mock('frappe-ui', async () => ({
  PageHeader: { template: '<header><slot /></header>' },
  toast: { error: vi.fn(), success: vi.fn() },
  ...(await import('../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Breadcrumbs')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Combobox')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Progress')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Skeleton')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/TextInput')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Tooltip')),
}))
vi.mock('@/platform/area-sidebar', () => ({ openAreaSidebar: vi.fn() }))

vi.hoisted(() => {
  globalThis.fetch = async (url: RequestInfo | URL) => {
    if (new URL(String(url), 'http://suite.test').pathname !== '/api/suite/storage')
      return new Promise<Response>(() => {})
    return new Response(
      JSON.stringify({
        data: {
          has_mail_directory: false,
          has_combined_storage: false,
          drive_bytes: 0,
          personal_drive_bytes: 0,
          shared_drive_bytes: 0,
          mail_bytes: 0,
          combined_bytes: 0,
          group_mail_bytes: 0,
          pending_invitations: 0,
          reserved_bytes: 0,
          allowance_bytes: null,
          effective_allowance_bytes: null,
          default_cap_bytes: null,
          fetched_at: '2026-11-18T00:00:00Z',
          stale: false,
          users: [],
          roots: [],
        },
      }),
    )
  }
})

let cleanup = () => {}
afterEach(() => cleanup())

it('keeps the Users header on screen while the local directory loads', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/admin/users', component: UsersView }],
  })
  await router.push('/admin/users')
  const root = document.createElement('div')
  document.body.append(root)
  const { default: MailAdminUsers } = await loadMailAdminUsers()
  const app = createApp(UsersView, { MailAdminUsers }).use(router).use(translationPlugin)
  app.mount(root)
  const framesWithoutHeader: string[] = []
  const observer = new MutationObserver(() => {
    if (!root.querySelector('header')?.textContent?.includes('Users'))
      framesWithoutHeader.push(root.innerHTML)
  })
  observer.observe(root, { childList: true, subtree: true })
  cleanup = () => {
    observer.disconnect()
    app.unmount()
    root.remove()
  }

  const search = root.querySelector<HTMLInputElement>('[aria-label="Search users"]')!
  expect(search).not.toBeNull()
  search.focus()
  search.value = 'Maya'
  search.dispatchEvent(new Event('input'))
  expect(root.querySelector('[aria-busy="true"]')?.textContent ?? '').toContain('Email')

  await vi.waitFor(() => expect(root.textContent).toContain('Invite users'), {
    timeout: 3000,
  })

  expect(root.querySelector('[aria-label="Search users"]')).toBe(search)
  expect(document.activeElement).toBe(search)
  expect(search.value).toBe('Maya')
  expect(framesWithoutHeader).toEqual([])
  expect(root.querySelector('header')?.textContent).toContain('Users')
  expect(root.querySelector('[aria-busy="true"]')?.textContent ?? '').toContain('Email')
})
