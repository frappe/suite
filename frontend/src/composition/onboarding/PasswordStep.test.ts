import { afterEach, expect, it, vi } from 'vitest'
import { createApp, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import PasswordStep from './PasswordStep.vue'

const server = vi.hoisted(() => ({ jmap: true }))
vi.mock('@/api', () => ({
  api: {
    suite: { account: { changePassword: 'changePassword' } },
    mail: { settings: { credentials: 'credentials', updateCredentials: 'updateCredentials' } },
  },
  client: { query: vi.fn() },
  useMutation: () => ({ isPending: false, error: null, run: vi.fn() }),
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
