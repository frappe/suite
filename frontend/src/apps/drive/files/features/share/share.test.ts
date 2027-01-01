import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import {
  rolesFor,
  type DriveGrant,
  type ExplainRow,
  type GrantList,
} from '@/apps/drive/client/grants'
import { driveLinks } from '@/apps/drive/client/links'
import { openDriveDocumentSession } from '@/apps/drive/client/session'
import { testClient } from '@/apps/drive/client/testClient'
import { TransportError, type Transport } from '@/platform/transport'

import ShareBody from './ShareBody.vue'
import { accessLossMessage } from './shareFormat'
import { shareSections } from './shareModel'
import { useShare } from './useShare'

const NOW = new Date('2026-09-30T12:00:00')
const endOfDay = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 23, 59, 59).toISOString().replace('.000Z', 'Z')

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

const node = (kind: string, role = 50) => ({
  name: 'doc',
  title: 'Plan',
  kind,
  parent_node: 'folder',
  root: 'root',
  state: 'Active',
  trash_root: null,
  trashed_at: null,
  size: 0,
  mime: null,
  url: null,
  content_doctype: kind === 'document' ? 'Writer Document' : null,
  content_docname: kind === 'document' ? 'w1' : null,
  is_template: 0,
  owner: {
    id: 'asha@example.com',
    full_name: 'Asha',
    user_image: null,
    email: null,
    is_guest: false,
  },
  creation: null,
  modified: null,
  content_modified: null,
  access: { role },
})

interface Call {
  id: string
  input: Record<string, unknown>
}

function fakeServer(answer: (call: Call) => unknown) {
  const calls: Call[] = []
  const transport: Transport = {
    request: async (operation, input) => {
      if (!input || typeof input !== 'object') throw new Error('Expected a Drive request object')
      const call = { id: operation.id, input: Object.fromEntries(Object.entries(input)) }
      calls.push(call)
      const result = answer(call)
      if (result instanceof Error) throw result
      return fromAny(result)
    },
  }
  return { calls, transport }
}

describe('roles offered (spec §7.5)', () => {
  it('offers Upload only where there are items to add, Manage only to people, and View only to the public', () => {
    const labels = (kind: Parameters<typeof rolesFor>[0], nodeKind: string) =>
      rolesFor(kind, nodeKind).map((role) => role.label)
    expect(labels('user', 'folder')).toEqual(['View', 'Comment', 'Upload', 'Edit', 'Manage'])
    expect(labels('group', 'document')).toEqual(['View', 'Comment', 'Edit', 'Manage'])
    expect(labels('general', 'folder')).toEqual(['View', 'Comment', 'Upload', 'Edit'])
    expect(labels('general', 'file')).toEqual(['View', 'Comment', 'Edit'])
    expect(labels('public', 'folder')).toEqual(['View'])
    expect(labels('link', 'document')).toEqual(['View', 'Comment', 'Edit'])
  })
})

describe('share sections (spec §7.3, §7.6, §7.9)', () => {
  const list: GrantList = {
    grants: [
      grant('asha@example.com', 40),
      grant('old@example.com', 10, { expires_on: endOfDay(2026, 9, 1) }),
      grant('$GROUP:Design team', 0),
      grant('$LINK:abcdefghijklmnopqrstuv', 10, {
        has_password: true,
        url: '/l/abcdefghijklmnopqrstuv',
      }),
    ],
    inherited: [
      {
        grant: grant('$PUBLIC', 10, { node: 'folder' }),
        redacted: false,
        source_node: 'folder',
        source_title: 'Launch',
      },
      {
        grant: grant('$GROUP:Design team', 20, { node: 'folder' }),
        redacted: false,
        source_node: 'folder',
        source_title: 'Launch',
      },
      {
        grant: grant('$LINK:launchlinklaunchlink12', 10, { node: 'folder' }),
        redacted: false,
        source_node: 'folder',
        source_title: 'Launch',
      },
      {
        grant: {
          node: 'root',
          principal: '$LINK',
          role: 10,
          expires_on: null,
          has_password: false,
        },
        redacted: true,
        source_node: 'root',
        source_title: 'My files',
      },
      {
        grant: grant('$GENERAL', 30, { node: 'root' }),
        redacted: false,
        source_node: 'root',
        source_title: 'My files',
      },
    ],
    access: [],
    owner: null,
  }

  it('keeps expired rows and denies in People, and shows public access from a parent', () => {
    const sections = shareSections(list, 'document', NOW)

    expect(sections.people.map((row) => [row.grant.principal, row.expired, row.denied])).toEqual([
      ['asha@example.com', false, false],
      ['old@example.com', true, false],
      ['$GROUP:Design team', false, true],
    ])
    expect(sections.public).toMatchObject({ state: 'inherited', entry: { source_title: 'Launch' } })
    expect(sections.organization).toMatchObject({
      state: 'inherited',
      entry: { source_title: 'My files' },
    })
    expect(sections.links?.map((row) => row.grant.has_password)).toEqual([true])
  })

  it('keeps an expired org-wide row greyed with Remove, and says what applies meanwhile', () => {
    const sections = shareSections(
      {
        grants: [grant('$GENERAL', 40, { expires_on: endOfDay(2026, 9, 1) })],
        inherited: list.inherited,
        access: [],
        owner: null,
      },
      'document',
      NOW,
    )

    expect(sections.organization).toMatchObject({
      state: 'expired',
      row: { expired: true, grant: { principal: '$GENERAL' } },
      entry: { source_title: 'My files' },
    })
  })

  it('folds inherited grants per ancestor, and leaves out a group already denied here', () => {
    const sections = shareSections(list, 'document', NOW)

    expect(
      sections.inherited.map((part) => [
        part.title,
        part.rows.map((row) => [row.entry.grant.principal, row.deniable]),
      ]),
    ).toEqual([
      [
        'Launch',
        [
          ['$PUBLIC', true],
          ['$LINK:launchlinklaunchlink12', true],
        ],
      ],
      [
        'My files',
        [
          ['$LINK', false],
          ['$GENERAL', true],
        ],
      ],
    ])
  })

  it('gives each person and group one row with the access they really have', () => {
    const from = (principal: string, role: number, node: string) => ({
      grant: grant(principal, role, { node }),
      redacted: false,
      source_node: node,
      source_title: node,
    })
    const real = (principal: string, role: number, source: string, node: string) => ({
      principal,
      role,
      source_principal: source,
      source_node: node,
      source_title: node,
    })
    const viaFinance = real('asha@example.com', 50, '$GROUP:Finance', 'Budgets')
    const viaTeam = real('theo@example.com', 40, 'theo@example.com', 'Team')
    const sections = shareSections(
      {
        grants: [grant('asha@example.com', 40), grant('bo@example.com', 20)],
        inherited: [
          from('$GROUP:Finance', 50, 'Budgets'),
          from('theo@example.com', 10, 'Budgets'),
          from('asha@example.com', 10, 'Team'),
          from('theo@example.com', 40, 'Team'),
        ],
        access: [
          viaFinance,
          real('bo@example.com', 20, 'bo@example.com', 'doc'),
          real('$GROUP:Finance', 50, '$GROUP:Finance', 'Budgets'),
          viaTeam,
        ],
        owner: null,
      },
      'document',
      NOW,
    )

    expect(sections.people.map((row) => [row.grant.principal, row.higher, row.deniable])).toEqual([
      ['asha@example.com', viaFinance, true],
      ['bo@example.com', null, false],
    ])
    expect(
      sections.inherited.flatMap((part) =>
        part.rows.map((row) => [
          row.entry.grant.principal,
          row.access.role,
          row.access.source_node,
        ]),
      ),
    ).toEqual([
      ['$GROUP:Finance', 50, 'Budgets'],
      ['theo@example.com', 40, 'Team'],
    ])
  })

  it('lists the owner once, first, with nothing to deny or remove', () => {
    const owner = {
      id: 'faris@example.com',
      full_name: 'Faris',
      user_image: null,
      email: null,
      is_guest: false,
    }
    const ownGrant = (node: string) => grant(owner.id, 50, { node })
    const inFolder = shareSections(
      {
        grants: [grant('asha@example.com', 40)],
        inherited: [
          { grant: ownGrant('root'), redacted: false, source_node: 'root', source_title: 'Faris' },
          {
            grant: grant('$GENERAL', 10, { node: 'folder' }),
            redacted: false,
            source_node: 'folder',
            source_title: 'Launch',
          },
        ],
        access: [],
        owner,
      },
      'document',
      NOW,
    )

    expect(inFolder.owner).toEqual(owner)
    expect(inFolder.people.map((row) => row.grant.principal)).toEqual(['asha@example.com'])
    expect(inFolder.inherited.map((part) => part.title)).toEqual(['Launch'])

    const onRoot = shareSections(
      { grants: [ownGrant('root')], inherited: [], access: [], owner },
      'root',
      NOW,
    )
    expect(onRoot.owner).toEqual(owner)
    expect(onRoot.people).toEqual([])
  })

  it('hides Public on the web and Share links on a root', () => {
    const sections = shareSections(
      { grants: [grant('$GENERAL', 30)], inherited: [], access: [], owner: null },
      'root',
      NOW,
    )

    expect(sections.public).toBeNull()
    expect(sections.links).toBeNull()
    expect(sections.organization).toMatchObject({ state: 'local' })
  })
})

describe('share writes (spec §7.4, §7.7, §7.9)', () => {
  const link = grant('$LINK:abcdefghijklmnopqrstuv', 20, {
    has_password: true,
    expires_on: endOfDay(2099, 12, 31),
    url: '/l/abcdefghijklmnopqrstuv',
  })

  it('switches public access off by removing the local grant, never by a deny (§5.10)', async () => {
    let local: DriveGrant | null = grant('$PUBLIC', 10)
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_delete_grant') {
        local = null
        return { count: 1 }
      }
      return { grants: local ? [local] : [], inherited: [], access: [] }
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()
    expect(share.sections.value?.public?.state).toBe('local')

    await share.setPublic(false)

    expect(share.sections.value?.public).toEqual({ state: 'off' })
    expect(server.calls.filter((call) => call.id === 'node_put_grant')).toEqual([])
    expect(server.calls.find((call) => call.id === 'node_delete_grant')?.input).toMatchObject({
      node: 'doc',
      principal: '$PUBLIC',
    })
  })

  it('keeps an existing expiry when enabling local public access', async () => {
    const expiry = endOfDay(2099, 12, 31)
    const local = grant('$PUBLIC', 0, { expires_on: expiry })
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : call.id === 'node_grants'
          ? { grants: [local], inherited: [], access: [] }
          : local,
    )
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()

    await share.setPublic(true)

    expect(server.calls.find((call) => call.id === 'node_put_grant')?.input).toEqual({
      node: 'doc',
      principal: '$PUBLIC',
      role: 10,
      expires_on: expiry,
    })
  })

  it('changes a link by its grant id: an expiry without sending the password, and a role keeping the expiry', async () => {
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : call.id === 'node_grants'
          ? { grants: [link], inherited: [], access: [] }
          : link,
    )
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()
    const row = share.sections.value!.links![0]!

    await share.setExpiry(row, '2099-01-15')
    await share.setRole(row, 40)
    await share.remove(row)

    const writes = server.calls
      .filter((call) => call.id.startsWith('grant_'))
      .map((call) => [call.id, call.input])
    expect(writes).toEqual([
      [
        'grant_patch',
        { node: 'doc', grant: link.name, role: 20, expires_on: endOfDay(2099, 1, 15) },
      ],
      [
        'grant_patch',
        { node: 'doc', grant: link.name, role: 40, expires_on: endOfDay(2099, 12, 31) },
      ],
      ['grant_delete', { node: 'doc', grant: link.name }],
    ])
    expect(
      server.calls.some((call) => call.id === 'node_put_grant' || call.id === 'node_delete_grant'),
    ).toBe(false)
    expect(share.changed.value).toBe(true)
  })

  it('after Remove, reads access again and says why the person still has access', async () => {
    let grants = [grant('asha@example.com', 40)]
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_delete_grant') {
        grants = []
        return { count: 1 }
      }
      if (call.id === 'node_grants' && call.input.principal) {
        return {
          explain: {
            role: 20,
            source: 'grant',
            rows: [
              {
                node: 'folder',
                depth: 1,
                principal: '$GROUP:Design team',
                role: 20,
                expires_on: null,
                held: true,
                winner: true,
              },
            ],
          },
        }
      }
      return { grants, inherited: [], access: [] }
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    share.rememberName('asha@example.com', 'Asha')
    await share.load()

    await share.remove(share.sections.value!.people[0]!)

    expect(share.sections.value!.people).toEqual([])
    expect(share.notice.value).toBe('Removed Asha. Asha still has access through Design team.')
  })

  it('names the owner, the people the grants name, and the organization in its words', async () => {
    const asha = {
      id: 'asha@example.com',
      full_name: 'Asha Rao',
      user_image: '/files/asha.png',
      email: null,
      is_guest: false,
    }
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : {
            grants: [grant(asha.id, 40, { person: asha })],
            inherited: [],
            access: [],
            owner: {
              id: 'faris@example.com',
              full_name: 'Faris Ansari',
              user_image: null,
              email: null,
              is_guest: false,
            },
          },
    )
    const share = useShare('doc', { client: testClient(server.transport), workspace: 'Frappe' })
    await share.load()

    expect(share.label('faris@example.com')).toBe('Faris Ansari')
    expect(share.label(asha.id)).toBe('Asha Rao')
    expect(share.sections.value!.people[0]!.grant.person).toEqual(asha)
    expect(share.organization.value).toBe('Everyone at Frappe')
    expect(useShare('doc', { client: testClient(server.transport) }).organization.value).toBe(
      'Everyone in your organization',
    )
  })

  it('names an ancestor by its place for the caller, in the fold and in its words', async () => {
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : {
            grants: [],
            inherited: [
              {
                grant: grant('$GENERAL', 10, { node: 'root' }),
                redacted: false,
                source_node: 'root',
                source_title: 'Faris Ansari',
              },
            ],
            owner: null,
          },
    )
    const placeTitle = (place: { name: string; title: string }) =>
      place.name === 'root' ? 'My files' : place.title
    const share = useShare('doc', { client: testClient(server.transport), placeTitle })
    await share.load()

    expect(share.sections.value!.inherited.map((part) => part.title)).toEqual(['My files'])
    expect(share.sections.value!.organization).toMatchObject({
      state: 'inherited',
      entry: { source_title: 'My files' },
    })
  })

  it('shows a failed write on its own row and still reads the grants again', async () => {
    let reads = 0
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_put_grant') return new Error('That user does not exist')
      reads += 1
      return { grants: [grant('asha@example.com', 10)], inherited: [], access: [] }
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()

    await share.setRole(share.sections.value!.people[0]!, 40)

    expect(share.errors.get('asha@example.com')).toBe('That user does not exist')
    expect(reads).toBe(2)
    expect(share.changed.value).toBe(false)
  })

  it('creates a link with the chosen access, expiry and password, and refreshes access', async () => {
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : call.id === 'node_grants'
          ? { grants: [], inherited: [], access: [] }
          : grant('$LINK:new', 40, { url: '/l/new' }),
    )
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()

    expect(
      await share.newLink({
        role: 40,
        expires_on: '2027-01-15T23:59:59Z',
        password: 'test-password',
      }),
    ).toBe('/l/new')
    expect(
      server.calls.filter((call) => call.id === 'node_put_grant').map((call) => call.input),
    ).toEqual([
      {
        node: 'doc',
        principal: '$LINK',
        role: 40,
        expires_on: '2027-01-15T23:59:59Z',
        password: 'test-password',
      },
    ])
    expect(server.calls.filter((call) => call.id === 'node_grants')).toHaveLength(2)
    expect(share.changed.value).toBe(true)
  })

  it('creates a View link with no expiry or password when given no options', async () => {
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('document')
        : call.id === 'node_grants'
          ? { grants: [], inherited: [], access: [] }
          : grant('$LINK:new', 10, { url: '/l/new' }),
    )
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()

    expect(await share.newLink()).toBe('/l/new')
    expect(server.calls.find((call) => call.id === 'node_put_grant')?.input).toEqual({
      node: 'doc',
      principal: '$LINK',
      role: 10,
    })
  })

  it('sends an outsider a link with the same access, and notifies only users', async () => {
    const server = fakeServer((call) =>
      call.id === 'node_get'
        ? node('folder')
        : call.id === 'node_grants'
          ? { grants: [], inherited: [], access: [] }
          : grant('x', 10),
    )
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()

    await share.add(['asha@example.com', '$GROUP:Design team'], 20, true, ['guest@example.com'])

    expect(
      server.calls.filter((call) => call.id === 'node_put_grant').map((call) => call.input),
    ).toEqual([
      { node: 'doc', principal: 'asha@example.com', role: 20, notify: true },
      { node: 'doc', principal: '$GROUP:Design team', role: 20 },
      { node: 'doc', principal: '$LINK', role: 20, send_to: 'guest@example.com' },
    ])
  })

  it('keeps Share busy while it waits for who has access, so a second click cannot mail twice', async () => {
    let answer = () => {}
    const reading = new Promise<void>((resolve) => (answer = resolve))
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_grants')
        return reading.then(() => ({ grants: [], inherited: [], access: [] }))
      return { grant: grant('asha@example.com', 20) }
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    void share.load()

    const adding = share.add(['asha@example.com'], 20, true)
    expect(share.isPending('picker')).toBe(true)

    answer()
    await expect(adding).resolves.toEqual([])
    expect(share.isPending('picker')).toBe(false)
    expect(server.calls.filter((call) => call.id === 'node_put_grant')).toHaveLength(1)
  })

  it('keeps Undo after a failed Undo, so it can be tried again', async () => {
    let connected = false
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_grants' && call.input.principal) return new Error('Unknown')
      if (call.id === 'node_grants')
        return { grants: [grant('asha@example.com', 20)], inherited: [], access: [] }
      if (call.id === 'node_delete_grant') return { count: 1 }
      return connected ? { grant: grant('asha@example.com', 20) } : new Error('Connection lost')
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()
    await share.remove(share.sections.value!.people[0]!)
    const notice = share.notice.value
    expect(share.canUndo.value).toBe(true)

    await share.undoRemove()

    expect(share.canUndo.value).toBe(true)
    expect(share.notice.value).toBe(notice)
    expect(share.errors.get('undo')).toBe('Connection lost')

    connected = true
    await share.undoRemove()

    expect(share.canUndo.value).toBe(false)
    expect(share.errors.has('undo')).toBe(false)
  })

  it('keeps the error of every person it could not add, and says who each one is about', async () => {
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_put_grant' && call.input.principal !== 'leah@example.com')
        return new Error('That user is disabled')
      return call.id === 'node_grants'
        ? { grants: [], inherited: [], access: [] }
        : { grant: grant('leah@example.com', 20) }
    })
    const share = useShare('doc', { client: testClient(server.transport) })
    share.rememberName('maya@example.com', 'Maya Rao')
    await share.load()

    const left = await share.add(
      ['maya@example.com', 'leah@example.com', 'kenji@example.com'],
      20,
      false,
    )

    expect(left).toEqual(['maya@example.com', 'kenji@example.com'])
    expect(share.errors.get('picker')).toBe(
      'Maya Rao: That user is disabled\nkenji@example.com: That user is disabled',
    )
  })
})

describe('share writes that touch the caller (spec §7.4, §7.9)', () => {
  const ME = 'asha@example.com'
  const row = (
    node: string,
    depth: number,
    principal: string,
    role: number,
    held = true,
  ): ExplainRow => ({
    node,
    depth,
    principal,
    role,
    expires_on: null,
    pass: principal === '$PUBLIC' || principal.startsWith('$LINK') ? 2 : 1,
    held,
    winner: false,
  })

  interface SetupOptions {
    source?: string
    personalRoot?: string
  }

  function setup(
    local: DriveGrant[],
    rows: ExplainRow[],
    { source = 'grant', personalRoot }: SetupOptions = {},
  ) {
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document')
      if (call.id === 'node_grants' && call.input.principal)
        return { explain: { role: 50, source, rows } }
      if (call.id === 'node_grants') return { grants: local, inherited: [], access: [] }
      if (call.id === 'node_delete_grant') return { count: 3 }
      return { grant: local[0] }
    })
    const asked: number[] = []
    let answer = false
    const share = useShare('doc', {
      client: testClient(server.transport),
      me: ME,
      roots: personalRoot
        ? { personal: { node: personalRoot, title: 'My files' }, organization: null }
        : null,
      confirmLoss: async (after) => {
        asked.push(after)
        return answer
      },
    })
    const writes = () =>
      server.calls.filter((call) => call.id === 'node_put_grant' || call.id === 'node_delete_grant')
    return { share, asked, writes, agree: () => (answer = true) }
  }

  it('asks before removing the group that gives the caller Manage, and writes nothing if they decline', async () => {
    const leads = grant('$GROUP:Leads', 50)
    const { share, asked, writes, agree } = setup(
      [leads],
      [row('root', 0, '$GENERAL', 40), row('doc', 2, '$GROUP:Leads', 50)],
    )
    await share.load()

    await share.remove(share.sections.value!.people[0]!)
    expect(asked).toHaveLength(1)
    expect(writes()).toEqual([])

    agree()
    await share.remove(share.sections.value!.people[0]!)
    expect(writes().map((call) => call.id)).toEqual(['node_delete_grant'])
  })

  it('asks before denying here an inherited grant the caller holds, but not one they do not hold', async () => {
    const { share, asked, writes } = setup(
      [],
      [row('folder', 1, ME, 50), row('folder', 1, '$GROUP:Sales', 20, false)],
    )
    await share.load()

    await share.deny('$GROUP:Sales')
    expect(asked).toHaveLength(0)
    await share.deny(ME)
    expect(asked).toHaveLength(1)
    expect(writes().map((call) => call.input.principal)).toEqual(['$GROUP:Sales'])
  })

  it('tells the confirm what the caller keeps when the group that gives them Manage goes to View', async () => {
    const { share, asked, writes } = setup(
      [grant('$GROUP:Leads', 50)],
      [row('doc', 2, '$GROUP:Leads', 50)],
    )
    await share.load()

    await share.setRole(share.sections.value!.people[0]!, 10)

    expect(asked).toEqual([10])
    expect(writes()).toEqual([])
    expect(accessLossMessage(10, 'document', false)).toBe(
      'You will only be able to view this item.',
    )
    expect(accessLossMessage(0, 'folder', false)).toBe(
      'You will lose access to this folder and the items inside it.',
    )
    expect(accessLossMessage(20, 'document', true)).toBe(
      'You will only be able to comment on this item. As a Suite Admin you can still change its sharing.',
    )
  })

  it("does not ask Drive's own account, which holds every right", async () => {
    const { share, asked } = setup([grant('$GENERAL', 10)], [], { source: 'system' })
    await share.load()

    await share.setGeneral('$GENERAL', 20)
    expect(asked).toEqual([])
  })

  it('does not ask when the caller keeps Manage through their own row', async () => {
    const { share, asked, writes } = setup(
      [grant(ME, 50), grant('$GROUP:Leads', 50)],
      [row('doc', 2, ME, 50), row('doc', 2, '$GROUP:Leads', 50)],
    )
    await share.load()

    await share.setRole(share.sections.value!.people[1]!, 10)
    expect(asked).toHaveLength(0)
    expect(writes()).toHaveLength(1)
  })

  it('does not ask when the caller shares a file in their own Drive with everyone or a group', async () => {
    const { share, asked, writes } = setup(
      [],
      [row('root', 0, ME, 50), row('root', 0, '$GROUP:Leads', 10)],
      { personalRoot: 'root' },
    )
    await share.load()

    await share.setGeneral('$GENERAL', 10)
    await share.add(['$GROUP:Leads'], 20, false)
    expect(asked).toEqual([])
    expect(writes()).toHaveLength(2)
  })

  it('does not ask before removing a group in the caller’s own Drive, where they always hold Manage', async () => {
    const { share, asked, writes } = setup(
      [grant('$GROUP:Leads', 50), grant('$GENERAL', 10)],
      [row('doc', 2, '$GROUP:Leads', 50), row('doc', 2, '$GENERAL', 10)],
      { personalRoot: 'root' },
    )
    await share.load()

    await share.remove(share.sections.value!.people[0]!)
    expect(asked).toEqual([])
    expect(writes().map((call) => call.id)).toEqual(['node_delete_grant'])
  })

  it('asks before denying everyone cuts off Manage from above, never before a lower share', async () => {
    const { share, asked } = setup([], [row('root', 0, ME, 50)], { personalRoot: 'elsewhere' })
    await share.load()

    await share.setGeneral('$GENERAL', 10)
    expect(asked).toEqual([])
    await share.deny('$GENERAL')
    expect(asked).toEqual([0])
  })

  it('keeps the org-wide expiry on a role change, and counts only the items inside', async () => {
    const general = grant('$GENERAL', 10, { expires_on: endOfDay(2099, 3, 1) })
    const { share, writes } = setup([general, grant('bo@example.com', 20)], [row('doc', 2, ME, 50)])
    share.rememberName('bo@example.com', 'Bo')
    await share.load()

    await share.setGeneral('$GENERAL', 20)
    await share.remove(share.sections.value!.people[0]!, true)

    expect(writes()[0]!.input).toEqual({
      node: 'doc',
      principal: '$GENERAL',
      role: 20,
      expires_on: endOfDay(2099, 3, 1),
    })
    expect(share.notice.value).toMatch(/^Removed from 2 items inside\./)
  })

  it('drops what the page behind read only when a write takes away the caller’s own access', async () => {
    const invalidate = vi.spyOn(driveLinks, 'invalidateAccess')
    const removeMine = async (loses: boolean) => {
      invalidate.mockClear()
      let removed = false
      const { transport } = fakeServer((call) => {
        if (call.id === 'node_get')
          return removed && loses
            ? new TransportError({ type: 'DriveNotFound', message: 'Not found', status: 404 })
            : node('document')
        if (call.id === 'node_grants') return { grants: [grant(ME, 50)], inherited: [], access: [] }
        removed = true
        return { count: 1 }
      })
      const share = useShare('doc', { client: testClient(transport) })
      await share.load()
      await share.remove(share.sections.value!.people[0]!)
      return share
    }
    try {
      await removeMine(false)
      expect(invalidate).not.toHaveBeenCalled()
      expect((await removeMine(true)).loadError.value).toBe(
        'You no longer have access to this item.',
      )
      expect(invalidate).toHaveBeenCalledTimes(1)
    } finally {
      invalidate.mockRestore()
    }
  })

  it('shares concurrent reads while only the newest load publishes', async () => {
    let answer: ((value: unknown) => void) | undefined
    const transport: Transport = {
      request: (operation) =>
        operation.id === 'node_get'
          ? fromAny(
              new Promise<unknown>((resolve) => {
                answer = resolve
              }),
            )
          : fromAny(Promise.resolve({ grants: [], inherited: [], access: [] })),
    }
    const share = useShare('doc', { client: testClient(transport) })
    const first = share.load()
    const second = share.load()
    await vi.waitFor(() => expect(answer).toBeDefined())
    answer!({ ...node('document'), title: 'New' })
    await Promise.all([first, second])
    expect(share.node.value?.title).toBe('New')
  })
})

describe('opening the share dialog fast', () => {
  function heldServer() {
    const asked: string[] = []
    const release = new Map<string, () => void>()
    const transport: Transport = {
      request: (operation) => {
        asked.push(operation.id)
        const value =
          operation.id === 'node_get' ? node('folder') : { grants: [], inherited: [], access: [] }
        return new Promise((resolve) => {
          release.set(operation.id, () => resolve(fromAny(value)))
        })
      },
    }
    return { asked, release, client: testClient(transport) }
  }

  it('shows the item the opener knows at once, and asks who has access without waiting for the item', async () => {
    const server = heldServer()
    const share = useShare('doc', { client: server.client, known: node('folder') })
    expect(share.node.value?.title).toBe('Plan')
    expect(share.canManage.value).toBe(true)
    const loading = share.load()
    await vi.waitFor(() => expect(server.asked).toEqual(['node_get', 'node_grants']))
    server.release.get('node_get')!()
    server.release.get('node_grants')!()
    await loading
    expect(share.sections.value).not.toBeNull()
  })

  it("takes its first read from the opener's reads, and asks the server after a write", async () => {
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('folder')
      if (call.id === 'node_grants')
        return {
          grants: [grant('asha@example.com', 20), grant('theo@example.com', 10)],
          inherited: [],
          access: [],
        }
      return grant('asha@example.com', 20)
    })
    const share = useShare('doc', {
      client: testClient(server.transport),
      reads: {
        node: Promise.resolve(fromAny(node('folder'))),
        list: Promise.resolve(
          fromPartial<GrantList>({
            grants: [grant('asha@example.com', 40)],
            inherited: [],
            access: [],
          }),
        ),
      },
    })
    const principals = () => share.sections.value!.people.map((row) => row.grant.principal)

    await share.load()
    expect(server.calls).toEqual([])
    expect(principals()).toEqual(['asha@example.com'])

    await share.setRole(share.sections.value!.people[0]!, 20)

    expect(server.calls.map((call) => call.id)).toEqual([
      'node_put_grant',
      'node_get',
      'node_grants',
    ])
    expect(principals()).toEqual(['asha@example.com', 'theo@example.com'])
  })

  it('does not read who has access when the fresh item says the caller can no longer manage it', async () => {
    const server = fakeServer((call) => (call.id === 'node_get' ? node('folder', 30) : undefined))
    const share = useShare('doc', { client: testClient(server.transport) })
    await share.load()
    expect(server.calls.map((call) => call.id)).toEqual(['node_get'])
    expect(share.canManage.value).toBe(false)
    expect(share.loadError.value).toBe('')
  })
})

describe('document session share (spec §8.6, §8.8)', () => {
  it('reads access again after each write in the dialog, before it closes; Share is offered only with Manage', async () => {
    let role = 50
    const server = fakeServer((call) => {
      if (call.id === 'node_get') return node('document', role)
      if (call.id === 'node_grants')
        return { grants: [grant('asha@example.com', 50)], inherited: [], access: [] }
      if (call.id === 'node_put_grant') role = 40
      return grant('asha@example.com', 40)
    })
    let whileOpen: boolean | undefined
    const session = await openDriveDocumentSession('doc', {
      client: testClient(server.transport),
      setInterval: fromPartial<typeof setInterval>(vi.fn()),
      clearInterval: fromPartial<typeof clearInterval>(vi.fn()),
      share: async (id) => {
        const share = useShare(id, { client: testClient(server.transport) })
        await share.load()
        await share.setRole(share.sections.value!.people[0]!, 40)
        await Promise.resolve()
        whileOpen = session.canShare.value
      },
    })
    expect(session.canShare.value).toBe(true)

    await session.share()

    expect(whileOpen).toBe(false)
    expect(session.canShare.value).toBe(false)
    session.dispose()
  })
})

describe('share dialog words (spec §7.3)', () => {
  it('says a document is not public, and that a deny blocks public access here', async () => {
    const said = async (grants: DriveGrant[]) => {
      const server = fakeServer((call) => {
        if (call.id === 'node_get') return node('document')
        if (call.id === 'node_grants') return { grants, inherited: [], access: [] }
        return null
      })
      const state = useShare('doc', { client: testClient(server.transport) })
      await state.load()
      const root = document.createElement('div')
      const app = createApp({ setup: () => () => h(ShareBody, { state }) })
      app.mount(root)
      await nextTick()
      const words = root.textContent ?? ''
      app.unmount()
      return words
    }

    expect(await said([])).toContain('Not public')
    const blocked = await said([grant('$PUBLIC', 0)])
    expect(blocked).toContain('Public access blocked here')
    expect(blocked).not.toContain('Denied')
  })
})
