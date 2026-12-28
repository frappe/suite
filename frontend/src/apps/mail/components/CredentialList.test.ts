import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import { translate } from '@/platform/translation'

import CredentialList from './CredentialList.vue'

interface Row {
  id: string
  description: string
  created_at: string
  expires_at: string | null
  is_suite_login: boolean
}

interface Call {
  name: string
  body: Record<string, unknown>
}

const server = vi.hoisted(() => {
  const calls: Call[] = []
  const reads: Promise<Response>[] = []
  return { rows: new Map<string, Row[]>(), calls, reads, made: 0 }
})
vi.hoisted(() => {
  const respond = (message: Row[] | (Row & { secret: string }) | null) =>
    new Response(JSON.stringify({ message }))
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    const name = url.split('?')[0].split('.').pop() ?? ''
    const body: Record<string, unknown> = JSON.parse(String(init?.body ?? '{}'))
    server.calls.push({ name, body })
    const read = name.startsWith('get_') ? server.reads.shift() : undefined
    if (read) return read
    const key = `${String(body.member_id ?? 'me')}|${String(body.kind)}`
    const rows = server.rows.get(key) ?? []
    server.rows.set(key, rows)
    if (name.startsWith('create_')) {
      server.made += 1
      const row = {
        id: `credential-${server.made}`,
        description: String(body.description),
        created_at: '2026-12-01T00:00:00Z',
        expires_at: typeof body.expires_at === 'string' ? body.expires_at : null,
        is_suite_login: false,
      }
      rows.unshift(row)
      return respond({ ...row, secret: 'shown-once-secret' })
    }
    if (name.startsWith('revoke_')) {
      server.rows.set(
        key,
        rows.filter((row) => row.id !== body.id),
      )
      return respond(null)
    }
    return respond(rows)
  }
})

const feedback = vi.hoisted(() => ({ confirm: vi.fn<() => Promise<boolean>>() }))
vi.mock('@/platform/feedback', () => ({
  confirm: feedback.confirm,
  failureLine: (error: Error | null) => error?.message,
  Dropdown: defineComponent({
    props: ['options'],
    template:
      '<span><button v-for="o in options" @click="o.onClick()">{{ o.label }}</button></span>',
  }),
}))
vi.mock('@/apps/mail/utils', () => ({ raiseToast: vi.fn(), copyToClipBoard: vi.fn() }))
vi.mock('@/apps/mail/utils/datetime', () => ({ formatDateTime: (value: string) => value }))
const passThrough = vi.hoisted(() => ({ template: '<div><slot /></div>' }))
vi.mock('frappe-ui', () => ({
  Skeleton: defineComponent({ template: '<div />' }),
  Button: defineComponent({ props: ['label'], template: '<button>{{ label }}</button>' }),
  Dialog: defineComponent({
    props: ['open', 'title', 'actions'],
    template: `<div v-if="open" role="dialog" :aria-label="title"><slot />
      <button v-for="a in actions" @click="a.onClick()">{{ a.label }}</button></div>`,
  }),
  ErrorMessage: defineComponent({ props: ['message'], template: '<p>{{ message }}</p>' }),
  FormControl: defineComponent({
    props: ['modelValue', 'value', 'options', 'type', 'label'],
    emits: ['update:modelValue'],
    template: `<select v-if="type === 'select'" :aria-label="label" :value="modelValue"
      @change="$emit('update:modelValue', $event.target.value)">
      <option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
    <input v-else :aria-label="label" :value="value ?? modelValue"
      @input="$emit('update:modelValue', $event.target.value)" />`,
  }),
}))
vi.mock('frappe-ui/list', () => ({
  List: passThrough,
  ListCell: passThrough,
  ListRow: defineComponent({
    props: ['value'],
    template: '<div role="row" :data-id="value"><slot /></div>',
  }),
  ListRows: defineComponent({
    props: ['items'],
    template: '<div><slot v-for="item in items" :item="item" /></div>',
  }),
}))

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  server.rows.clear()
  server.calls.length = 0
  server.reads.length = 0
  feedback.confirm.mockReset()
})

function mount(props: { kind: 'app_password' | 'api_key'; memberId?: string }) {
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({
    render: () =>
      h(CredentialList, props, {
        heading: ({ add }: { add: () => void }) => h('button', { onClick: add }, 'Add'),
      }),
  })
  app.config.globalProperties.__ = translate
  apps.push(app)
  app.mount(element)
  return element
}

function button(scope: ParentNode, label: string) {
  const found = Array.from(scope.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  )
  if (!found) throw new Error(`No ${label} button`)
  return found
}

function field(scope: ParentNode, label: string) {
  const found = scope.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)
  if (!found) throw new Error(`No ${label} field`)
  return found
}

describe('Credentials', () => {
  it('shows a new app password once and lists it on the person’s own account', async () => {
    const element = mount({ kind: 'app_password' })
    await vi.waitFor(() => expect(element.textContent).toContain('No app passwords yet.'))

    button(element, 'Add').click()
    await nextTick()
    const name = field(element, 'Name')
    name.value = 'Thunderbird'
    name.dispatchEvent(new Event('input'))
    const expires = field(element, 'Expires')
    expires.value = '30'
    expires.dispatchEvent(new Event('change'))
    await nextTick()
    button(element, 'Create').click()

    await vi.waitFor(() =>
      expect(element.querySelector('[aria-label="App password"]')).toHaveProperty(
        'value',
        'shown-once-secret',
      ),
    )
    const created = server.calls.find((call) => call.name === 'create_own_credential')
    expect(created?.body).toMatchObject({ kind: 'app_password', description: 'Thunderbird' })
    expect(created?.body).not.toHaveProperty('member_id')
    const days = (Date.parse(String(created?.body.expires_at)) - Date.now()) / 86_400_000
    expect(Math.round(days)).toBe(30)
    await vi.waitFor(() =>
      expect(element.querySelector('[role="row"]')?.textContent).toContain('Thunderbird'),
    )
  })

  it('lists Suite’s own app password without a way to revoke it', async () => {
    server.rows.set('maya@acme.test|app_password', [
      {
        id: 'suite-1',
        description: 'Suite',
        created_at: '2026-11-01T00:00:00Z',
        expires_at: null,
        is_suite_login: true,
      },
    ])
    const element = mount({ kind: 'app_password', memberId: 'maya@acme.test' })
    await vi.waitFor(() => expect(element.querySelector('[data-id="suite-1"]')).not.toBeNull())
    const row = element.querySelector('[data-id="suite-1"]')
    expect(row?.textContent).toContain('Used by Suite')
    expect(row?.querySelector('button')).toBeNull()
  })

  it('revokes a member’s API key only once the admin confirms', async () => {
    server.rows.set('maya@acme.test|api_key', [
      {
        id: 'key-1',
        description: 'Backup script',
        created_at: '2026-11-01T00:00:00Z',
        expires_at: null,
        is_suite_login: false,
      },
    ])
    const element = mount({ kind: 'api_key', memberId: 'maya@acme.test' })
    await vi.waitFor(() => expect(element.querySelector('[data-id="key-1"]')).not.toBeNull())

    feedback.confirm.mockResolvedValueOnce(false)
    button(element, 'Revoke').click()
    await vi.waitFor(() => expect(feedback.confirm).toHaveBeenCalledTimes(1))
    expect(server.calls.some((call) => call.name.startsWith('revoke_'))).toBe(false)

    feedback.confirm.mockResolvedValueOnce(true)
    button(element, 'Revoke').click()
    await vi.waitFor(() => expect(element.querySelector('[data-id="key-1"]')).toBeNull())
    expect(server.calls.find((call) => call.name.startsWith('revoke_'))).toEqual({
      name: 'revoke_member_credential',
      body: { member_id: 'maya@acme.test', kind: 'api_key', id: 'key-1' },
    })
  })

  it('says why the list did not load, and calls it empty only once a retry finds nothing', async () => {
    const refusal = 'Mailroom does not accept requests from this server’s address.'
    const first = Promise.withResolvers<Response>()
    const second = Promise.withResolvers<Response>()
    server.reads.push(first.promise, second.promise)
    const element = mount({ kind: 'api_key' })
    await vi.waitFor(() => expect(server.calls).toHaveLength(1))
    expect(element.querySelector('[role="row"]')).toBeNull()
    expect(element.textContent).not.toContain('No API keys yet.')

    first.resolve(
      new Response(
        JSON.stringify({
          _server_messages: JSON.stringify([JSON.stringify({ message: refusal })]),
        }),
        { status: 403 },
      ),
    )
    await vi.waitFor(() =>
      expect(element.querySelector('[role="alert"]')?.textContent).toContain(refusal),
    )
    expect(element.textContent).not.toContain('No API keys yet.')

    button(element, 'Retry').click()
    await vi.waitFor(() => expect(server.calls).toHaveLength(2))
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(refusal)

    second.resolve(new Response(JSON.stringify({ message: [] })))
    await vi.waitFor(() => expect(element.textContent).toContain('No API keys yet.'))
    expect(element.querySelector('[role="alert"]')).toBeNull()
  })
})
