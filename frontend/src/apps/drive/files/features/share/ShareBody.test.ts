import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, type PropType, type VNode } from 'vue'

import type { DriveGrant, GrantList } from '@/apps/drive/client/grants'
import { testClient } from '@/apps/drive/client/testClient'
import { confirm } from '@/platform/feedback'
import type { Transport } from '@/platform/transport'

import ShareBody from './ShareBody.vue'
import { useShare } from './useShare'

interface MenuItem {
  label: string
  onClick?: () => unknown
  slots?: { suffix?: () => VNode }
}

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Badge')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Checkbox')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Combobox')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/DatePicker')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Password')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Select')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Skeleton')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/Switch')),
  ...(await import('../../../../../../../node_modules/frappe-ui/src/components/TextInput')),
  Dropdown: defineComponent({
    props: {
      options: {
        type: fromPartial<PropType<Array<MenuItem | { group: string; options: MenuItem[] }>>>(
          Array,
        ),
        default: () => [],
      },
    },
    setup:
      (props, { slots }) =>
      () =>
        h('div', [
          slots.default?.(),
          h(
            'menu',
            props.options
              .flatMap((item) => ('group' in item ? item.options : [item]))
              .map((item) =>
                h('button', { role: 'menuitem', onClick: item.onClick }, [
                  item.label,
                  item.slots?.suffix ? [' ', item.slots.suffix()] : null,
                ]),
              ),
          ),
        ]),
  }),
}))
const viewer = vi.hoisted(() => ({ member: true }))
vi.mock('@/platform/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform/session')>()
  const { computed } = await import('vue')
  return {
    ...original,
    useSession: () => {
      const session = original.useSession()
      return {
        ...session,
        capabilities: computed(() => ({ ...session.capabilities.value, member: viewer.member })),
      }
    },
  }
})
vi.mock('@/platform/feedback', () => ({
  confirm: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}))

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  viewer.member = true
})

const grant = (principal: string, role: number, extra: Partial<DriveGrant> = {}): DriveGrant => ({
  name: `g-${principal}`,
  node: 'doc',
  principal,
  role,
  expires_on: null,
  has_password: false,
  sent_to: null,
  ...extra,
})

function server(inherited: GrantList['inherited'] = [], kind = 'file') {
  const local = new Map<string, DriveGrant>()
  const writes: Array<{ id: string; principal: unknown; role?: unknown; notify?: unknown }> = []
  const transport: Transport = {
    request: async (operation, input) => {
      const {
        principal,
        role,
        notify,
        grant: id,
      } = fromAny<{ principal?: string; role?: number; notify?: boolean; grant?: string }, unknown>(
        input ?? {},
      )
      if (operation.id === 'node_get')
        return fromAny({ kind, name: 'doc', title: 'Plan', access: { role: 50 } })
      if (operation.id === 'grant_delete' && id) {
        writes.push({ id: operation.id, principal: id })
        for (const [key, value] of local) if (value.name === id) local.delete(key)
        return fromAny({ count: 1 })
      }
      if (operation.id === 'node_put_grant' && principal && typeof role === 'number') {
        const write: (typeof writes)[number] = { id: operation.id, principal, role }
        if (notify !== undefined) write.notify = notify
        writes.push(write)
        const written = grant(principal === '$LINK' ? '$LINK:new' : principal, role, {
          url: principal === '$LINK' ? '/l/new' : undefined,
        })
        local.set(written.principal, written)
        return fromAny(written)
      }
      if (operation.id === 'node_delete_grant' && principal) {
        writes.push({ id: operation.id, principal })
        local.delete(principal)
        return fromAny({ count: 1 })
      }
      return fromAny({ grants: [...local.values()], inherited, owner: null })
    },
  }
  return { local, writes, transport }
}

async function mount(transport: Transport, allowPublicLinks = true) {
  const state = useShare('doc', { client: testClient(transport) })
  await state.load()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup: () => () => h(ShareBody, { state, allowPublicLinks }) })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const row = (text: string) =>
    [...root.querySelectorAll('li')].find((item) => item.textContent?.includes(text))!
  const items = (text: string) =>
    [...row(text).querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((item) =>
      item.textContent?.trim(),
    )
  const choose = (text: string, label: string) =>
    [...row(text).querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
      .find((item) => item.textContent?.trim().startsWith(label))!
      .click()
  return { root, state, row, items, choose }
}

const publicFolder = {
  grant: grant('$PUBLIC', 10, { name: 'folder-public', node: 'folder' }),
  redacted: false,
  source_node: 'folder',
  source_title: 'Launch',
}

it('switches public access on and off here without writing a deny', async () => {
  const { local, writes, transport } = server()
  const { root, row } = await mount(transport)
  const toggle = () =>
    root.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Public on the web"]')!
  expect(row('Public on the web').textContent).toContain('Not public')

  toggle().click()
  await vi.waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'))
  expect(row('Public on the web').textContent).toContain('Anyone on the internet can view')
  toggle().click()
  await vi.waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('false'))

  expect(local.has('$PUBLIC')).toBe(false)
  expect(writes).toEqual([
    { id: 'node_put_grant', principal: '$PUBLIC', role: 10 },
    { id: 'node_delete_grant', principal: '$PUBLIC' },
  ])
  expect(row('Public on the web').textContent).toContain('Not public')
})

it('offers "Block public access here" on an item public through its folder, and Allow again undoes it', async () => {
  const { local, transport } = server([publicFolder])
  const { root, row, items, choose } = await mount(transport)
  expect(root.querySelector('[role="switch"]')).toBeNull()
  expect(row('Public on the web').textContent).toContain('via Launch')
  expect(items('Public on the web')).toEqual(['Block public access here'])

  choose('Public on the web', 'Block public access here')
  await vi.waitFor(() =>
    expect(row('Public on the web').textContent).toContain('Public access blocked here'),
  )
  expect(local.get('$PUBLIC')?.role).toBe(0)

  choose('Public on the web', 'Allow again')
  await vi.waitFor(() => expect(row('Public on the web').textContent).toContain('via Launch'))
  expect(local.has('$PUBLIC')).toBe(false)
})

it('changes the org access from one role menu, with a check on the current role and Remove last', async () => {
  const { local, transport } = server()
  const { row, items, choose } = await mount(transport)
  const org = 'Everyone in your organization'
  expect(items(org)).toEqual(['View', 'Comment', 'Edit'])

  choose(org, 'Comment')
  await vi.waitFor(() => expect(row(org).textContent).toContain('Can comment'))
  expect(local.get('$GENERAL')?.role).toBe(20)
  expect(items(org)).toEqual(['View', 'Comment Selected', 'Edit', 'Remove'])

  choose(org, 'Remove')
  await vi.waitFor(() => expect(row(org).textContent).toContain('Not shared'))
  expect(local.has('$GENERAL')).toBe(false)
})

it('tags a Guest and offers them Edit at most, while a member can be given Manage', async () => {
  const person = (id: string, full_name: string, is_guest: boolean) => ({
    id,
    full_name,
    user_image: null,
    email: id,
    is_guest,
  })
  const { local, transport } = server()
  local.set(
    'zoe@partner.test',
    grant('zoe@partner.test', 20, { person: person('zoe@partner.test', 'Zoe Park', true) }),
  )
  local.set(
    'leo@northwind.test',
    grant('leo@northwind.test', 20, { person: person('leo@northwind.test', 'Leo Das', false) }),
  )
  const { row, items } = await mount(transport)

  expect(row('zoe@partner.test').textContent).toContain('Guest')
  expect(items('zoe@partner.test').slice(0, 3)).toEqual(['View', 'Comment Selected', 'Edit'])
  expect(items('zoe@partner.test')).not.toContain('Manage')
  expect(row('leo@northwind.test').textContent).not.toContain('Guest')
  expect(items('leo@northwind.test')).toContain('Manage')
})

it('tells a Guest they cannot share, without offering a Retry that cannot succeed', async () => {
  viewer.member = false
  const { transport } = server()
  const refusing: Transport = {
    request: async (operation, input) => {
      if (operation.id !== 'node_get') throw new Error('Guests cannot share items')
      return transport.request(operation, input)
    },
  }
  const { root } = await mount(refusing)

  expect(root.textContent).toContain('Guests cannot share items.')
  expect(root.textContent).not.toContain('Could not load who has access')
})

it('asks before deleting a live link, and deletes an expired link at once', async () => {
  vi.mocked(confirm).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const { local, writes, transport } = server()
  local.set('$LINK:old', grant('$LINK:old', 10, { name: 'old', expires_on: '2020-01-01' }))
  local.set('$LINK:live', grant('$LINK:live', 10, { name: 'live', url: '/l/live' }))
  const { choose } = await mount(transport)

  choose('Expired', 'Delete link')
  await vi.waitFor(() => expect(writes).toEqual([{ id: 'grant_delete', principal: 'old' }]))
  expect(confirm).not.toHaveBeenCalled()

  choose('No expiry', 'Delete link')
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
  expect(vi.mocked(confirm).mock.calls[0]?.[0]).toMatchObject({ title: 'Delete this link?' })
  expect(writes).toHaveLength(1)
  choose('No expiry', 'Delete link')
  await vi.waitFor(() => expect(writes).toContainEqual({ id: 'grant_delete', principal: 'live' }))
})

it('offers Undo after Remove, which puts the role back without an email', async () => {
  const { local, writes, transport } = server()
  local.set('leo@northwind.test', grant('leo@northwind.test', 20))
  const { root, choose } = await mount(transport)

  choose('leo@northwind.test', 'Remove')
  const undo = () =>
    [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === 'Undo')
  await vi.waitFor(() => expect(undo()).toBeDefined())
  expect(root.querySelector('[role="status"]')?.textContent).toContain('Removed')
  undo()!.click()

  await vi.waitFor(() => expect(local.get('leo@northwind.test')?.role).toBe(20))
  expect(writes).toEqual([
    { id: 'node_delete_grant', principal: 'leo@northwind.test' },
    { id: 'node_put_grant', principal: 'leo@northwind.test', role: 20, notify: false },
  ])
  await vi.waitFor(() => expect(undo()).toBeUndefined())
})

it('says a public folder shows everything in it', async () => {
  const { transport } = server([], 'folder')
  const { root, row } = await mount(transport)
  root.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Public on the web"]')!.click()
  await vi.waitFor(() =>
    expect(row('Public on the web').textContent).toContain('Anyone can view everything in it'),
  )
})

it('shows the people field and the access list in place while who has access loads', async () => {
  const known = { kind: 'file', name: 'doc', title: 'Plan', access: { role: 50 } }
  let release: (() => void) | undefined
  const { transport } = server()
  const held: Transport = {
    request: (operation, input) =>
      operation.id === 'node_grants'
        ? new Promise((resolve) => {
            release = () => resolve(transport.request(operation, input))
          })
        : transport.request(operation, input),
  }
  const state = useShare('doc', { client: testClient(held), known: fromAny(known) })
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup: () => () => h(ShareBody, { state }) })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const loading = state.load()
  await vi.waitFor(() => expect(release).toBeDefined())
  expect(root.querySelector('[aria-label="Add people, groups or emails"]')).not.toBeNull()
  expect(root.textContent).toContain('Who has access')
  expect(root.querySelector('ul[aria-label="Loading who has access"]')).not.toBeNull()

  release!()
  await loading
  await vi.waitFor(() =>
    expect(root.querySelector('ul[aria-label="Loading who has access"]')).toBeNull(),
  )
  expect(root.textContent).toContain('Public on the web')
})

it('keeps who has access in view while people wait to be added', async () => {
  const { transport, local } = server()
  local.set('maya@example.com', grant('maya@example.com', 40))
  const state = useShare('doc', { client: testClient(transport) })
  await state.load()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ setup: () => () => h(ShareBody, { state, picked: 2 }) })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await vi.waitFor(() => expect(root.textContent).toContain('maya@example.com'))
  expect(root.textContent).toContain('Public on the web')
})

it('offers no role choice on access a folder gives, only denying it here', async () => {
  const group = {
    grant: grant('$GROUP:Design', 30, { name: 'folder-design', node: 'folder' }),
    redacted: false,
    source_node: 'folder',
    source_title: 'Launch',
  }
  const { transport, writes } = server([group])
  const { row, items, choose } = await mount(transport)
  await vi.waitFor(() => expect(row('via Launch')).toBeDefined())

  expect(items('via Launch')).toEqual(['Deny access here'])
  expect(row('via Launch').querySelector('[aria-label^="Access for"]')).toBeNull()
  choose('via Launch', 'Deny access here')
  await vi.waitFor(() =>
    expect(writes).toContainEqual({ id: 'node_put_grant', principal: '$GROUP:Design', role: 0 }),
  )
})

it('pauses public and link access while public links are off, offering only to remove it', async () => {
  vi.mocked(confirm).mockResolvedValueOnce(true)
  const { local, writes, transport } = server()
  local.set('$PUBLIC', grant('$PUBLIC', 10))
  local.set('$LINK:live', grant('$LINK:live', 20, { name: 'live', url: '/l/live' }))
  const { root, row, items, choose } = await mount(transport, false)
  const pub = 'Public on the web'
  const link = 'Anyone with this link'

  expect(root.textContent).toContain('Public links are turned off for this workspace.')
  expect(
    [...root.querySelectorAll('button')].map((item) => item.textContent?.trim()),
  ).not.toContain('Create link')
  expect(root.querySelector('[aria-label="Add people or groups"]')).not.toBeNull()
  for (const name of [pub, link]) {
    expect(row(name).textContent).toContain('Paused — public links are off')
    expect(row(name).querySelector('[aria-label^="Access for"]')).toBeNull()
  }
  expect(root.querySelector('[role="switch"]')).toBeNull()
  expect(root.querySelector('[aria-label^="Copy link"]')).toBeNull()
  expect(items(pub)).toEqual(['Remove'])
  expect(items(link)).toEqual(['Delete link'])

  choose(link, 'Delete link')
  await vi.waitFor(() => expect(writes).toEqual([{ id: 'grant_delete', principal: 'live' }]))
  choose(pub, 'Remove')
  await vi.waitFor(() => expect(root.textContent).not.toContain(pub))
  expect(writes).toContainEqual({ id: 'node_delete_grant', principal: '$PUBLIC' })
  expect(local.size).toBe(0)
})

it('handles expired, inherited, and denied public/link rows cleanly while public links are off', async () => {
  const { local, writes, transport } = server([
    {
      grant: grant('$PUBLIC', 10, { name: 'folder-pub', node: 'folder' }),
      redacted: false,
      source_node: 'folder',
      source_title: 'Handbook',
    },
  ])
  local.set('$LINK:blocked', grant('$LINK:blocked', 0, { name: 'deny-link' }))
  const { root, items, choose } = await mount(transport, false)
  const pub = 'Public on the web'
  const link = 'Anyone with this link'

  expect(root.querySelector('[role="switch"]')).toBeNull()
  expect(items(pub)).toEqual(['Block public access here'])
  expect(items(link)).toEqual(['Remove deny'])

  choose(pub, 'Block public access here')
  await vi.waitFor(() =>
    expect(writes).toContainEqual({ id: 'node_put_grant', principal: '$PUBLIC', role: 0 }),
  )
  choose(link, 'Remove deny')
  await vi.waitFor(() =>
    expect(writes).toContainEqual({ id: 'grant_delete', principal: 'deny-link' }),
  )
  expect(confirm).not.toHaveBeenCalled()

  cleanup?.()
  const expired = server()
  expired.local.set('$PUBLIC', grant('$PUBLIC', 10, { expires_on: '2020-01-01' }))
  const expiredView = await mount(expired.transport, false)
  expect(expiredView.root.querySelector('[role="switch"]')).toBeNull()
  expect(expiredView.items(pub)).toEqual(['Remove'])
})
