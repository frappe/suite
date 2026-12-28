import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, type PropType } from 'vue'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  RouterView,
  type Router,
} from 'vue-router'

import { driveLinks } from '@/apps/drive/client/links'
import { DRIVE_ROLES, type DriveNode } from '@/apps/drive/client/types'
import {
  DOCUMENT_TYPES_KEY,
  GUEST_FRAME_KEY,
  type DocumentTypeDefinition,
  type GuestFrame,
} from '@/platform/contracts'
import { TransportError, type Operation } from '@/platform/transport'

import { openingLocation } from '../features/document/openingLocation'
import { rememberShown } from '../features/preview/lastShown'

const { fromAny, fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const server = vi.hoisted(() => ({
  recents: fromPartial<string[]>([]),
  nodes: new Map<string, DriveNode>(),
  folderRole: 30,
  calls: fromPartial<Array<{ id: string; input: Record<string, unknown> }>>([]),
  download: fromPartial<null | (() => unknown)>(null),
  polls: fromPartial<unknown[]>([]),
  nextCursor: fromPartial<string | null>(null),
  gate: fromPartial<Promise<void> | null>(null),
  detailGate: fromPartial<Promise<void> | null>(null),
  detailRefusal: fromPartial<Error | null>(null),
  searchGate: fromPartial<Promise<void> | null>(null),
  listGate: fromPartial<Promise<void> | null>(null),
  refusal: fromPartial<Error | null>(null),
  batchFailures: fromPartial<string[]>([]),
}))

vi.mock('@/platform/transport', async (original) => {
  const actual = await original<typeof import('@/platform/transport')>()
  return {
    ...actual,
    transport: {
      request: async (operation: Operation, input: Record<string, unknown>) => {
        server.calls.push({ id: operation.id, input })
        const node = (name: unknown) => server.nodes.get(String(name))
        switch (operation.id) {
          case 'roots_discover':
            return { personal: { node: 'root', title: 'My files' }, organization: null }
          case 'node_get':
            await server.detailGate
            if (server.detailRefusal) throw server.detailRefusal
            return {
              ...(node(input.node) ?? {
                name: input.node,
                title: 'Drafts',
                kind: 'folder',
                parent_node: 'root',
                root: 'root',
                state: 'Active',
              }),
              access: { role: server.folderRole },
              breadcrumbs: [{ name: 'root', title: 'My files' }],
            }
          case 'node_create.create_document': {
            const created = {
              ...server.nodes.get('a')!,
              name: `doc-${server.nodes.size}`,
              title: String(input.title),
              kind: 'document' as const,
              parent_node: String(input.parent_node),
              content_doctype: String(input.content_doctype),
            }
            server.nodes.set(created.name, created)
            return created
          }
          case 'node_patch.trash': {
            await server.gate
            if (server.refusal) throw server.refusal
            const trashed = node(input.node)
            if (trashed) trashed.state = 'Trashed'
            return trashed
          }
          case 'node_patch.move': {
            await server.gate
            const moved = node(input.node)
            if (moved) moved.parent_node = String(input.parent_node)
            return moved
          }
          case 'node_batch': {
            await server.gate
            if (server.refusal) throw server.refusal
            const { nodes, patch } = fromAny<
              { nodes: string[]; patch: { state?: 'Active' | 'Trashed'; parent_node?: string } },
              unknown
            >(input)
            const changed = nodes.filter((name) => !server.batchFailures.includes(name))
            for (const name of changed) Object.assign(server.nodes.get(name)!, patch)
            return {
              ok: changed,
              failed: nodes
                .filter((name) => server.batchFailures.includes(name))
                .map((name) => ({ node: name, type: 'DriveForbidden', message: 'No' })),
            }
          }
          case 'node_children':
            if (server.listGate) {
              await server.listGate
            }
            return {
              rows: [...server.nodes.values()].filter(
                (row) => row.parent_node === input.node && row.state === 'Active',
              ),
              next_cursor: server.nextCursor,
            }
          case 'view_list':
            if (input.view === 'search') await server.searchGate
            else if (server.listGate) {
              await server.listGate
            }
            return { rows: server.recents.map((name) => node(name)), next_cursor: null }
          case 'view_clear_recents': {
            const named = input.nodes
            if (!Array.isArray(named) || !named.every((node) => typeof node === 'string'))
              throw new Error('Expected node names')
            const before = server.recents.length
            server.recents = server.recents.filter((name) => !named.includes(name))
            return { count: before - server.recents.length }
          }
          case 'download_start':
            return server.download?.()
          case 'download_get':
            return server.polls.shift()
          case 'notifications_list':
            return {
              rows: [
                {
                  name: 'notice-1',
                  read: 0,
                  creation: null,
                  download: {
                    name: 'download-1',
                    title: 'Photos.zip',
                    status: 'Ready',
                    delivery: 'Inbox',
                    size: 2048,
                    expires_at: null,
                    error: null,
                    url: '/api/suite/drive/downloads/download-1/content',
                  },
                },
              ],
              next_cursor: null,
            }
          case 'notifications_read.notification_names':
            return { count: 1 }
          case 'node_put_favourite':
          case 'node_delete_favourite': {
            const starred = node(input.node)
            if (starred) starred.favourite = operation.id === 'node_put_favourite'
            return { count: 1 }
          }
          default:
            throw new Error(`Unexpected request ${operation.id}`)
        }
      },
    },
  }
})

vi.mock('@/platform/session', async (original) => {
  const actual = await original<typeof import('@/platform/session')>()
  const { ref } = await import('vue')
  const status = ref('authenticated')
  return { ...actual, useSession: () => ({ ...actual.useSession(), status }) }
})

interface ShownToast {
  kind: string
  message: string
  options?: { id?: unknown; description?: string; duration?: number }
}
const feedback = vi.hoisted(() => ({
  toasts: fromPartial<ShownToast[]>([]),
  confirm: vi.fn(async (_options: { title: string; destructive?: boolean }) => true),
}))
vi.mock('@/platform/feedback', async () => {
  const { defineComponent, h } = await import('vue')
  const slotOnly = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  const show = (kind: string) => (message: string, options?: ShownToast['options']) => {
    feedback.toasts.push({ kind, message, options })
    return feedback.toasts.length
  }
  type Option = { label?: string; onClick?: () => unknown; options?: Option[] }
  const menu = defineComponent({
    props: { options: { type: fromPartial<PropType<Option[]>>(Array), default: () => [] } },
    setup:
      (props, { slots }) =>
      () =>
        h('div', { 'data-menu': '' }, [
          slots.default?.(),
          ...props.options
            .flatMap((item) => item.options ?? [item])
            .map((option) =>
              h('button', { role: 'menuitem', onClick: () => option.onClick?.() }, option.label),
            ),
        ]),
  })
  return {
    ContextMenu: slotOnly,
    Dropdown: menu,
    confirm: feedback.confirm,
    reportMutationError: (error: Error) => show('error')(error.message),
    toast: {
      success: show('success'),
      error: show('error'),
      info: show('info'),
      loading: show('loading'),
      dismiss: vi.fn(),
    },
  }
})

const listing = vi.hoisted(() => ({
  rows: fromPartial<DriveNode[]>([]),
  menu: fromPartial<null | ((row: DriveNode) => MenuGroup[])>(null),
  focused: fromPartial<DriveNode | null>(null),
  revealed: fromPartial<string[]>([]),
  highlighted: fromPartial<string[]>([]),
  missing: false,
}))
interface MenuGroup {
  group: string
  options: Array<{ label: string; onClick: () => unknown; disabled?: boolean }>
}
vi.mock('../features/FilesListing.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    default: defineComponent({
      props: {
        query: { type: fromPartial<PropType<{ rows: DriveNode[] }>>(Object), required: true },
        menuOptions: { type: fromPartial<PropType<(row: DriveNode) => MenuGroup[]>>(Function) },
      },
      setup(props, { expose }) {
        expose({
          focusedRow: () => listing.focused,
          reveal: async (id: string, options: { highlight?: boolean } = {}) => {
            listing.revealed.push(id)
            if (options.highlight) listing.highlighted.push(id)
            return !listing.missing
          },
        })
        return () => {
          listing.rows = props.query.rows
          listing.menu = props.menuOptions ?? null
          return h(
            'ul',
            props.query.rows.map((row) => h('li', row.title)),
          )
        }
      },
    }),
  }
})
const uploads = vi.hoisted(() => ({ upload: vi.fn() }))
vi.mock('../features/uploads/DriveUploads.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      setup(_props, { expose }) {
        expose({ upload: uploads.upload, pickFiles: vi.fn(), pickFolder: vi.fn() })
        return () => null
      },
    }),
  }
})
const dialogs = vi.hoisted(() => ({
  showDetails: vi.fn(async () => {}),
  share: vi.fn(async (_node: string) => false),
}))
vi.mock('@/apps/drive', async (original) => ({
  ...(await original<typeof import('@/apps/drive')>()),
  useDriveDialogs: () => ({ ...dialogs, move: vi.fn() }),
}))

interface ShortcutConfig {
  combo: string
  description: string
  enabled?: () => boolean
  handler: (event: KeyboardEvent) => void
}
const shortcuts = vi.hoisted((): ShortcutConfig[] => [])
function press(combo: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { cancelable: true })
  const live = shortcuts.find((each) => each.combo === combo && (each.enabled?.() ?? true))
  live?.handler(event)
  return event
}

function quiet(part?: string) {
  return defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', { 'data-part': part }, slots.default?.()),
  })
}
vi.mock('frappe-ui', async () => ({
  Alert: quiet(),
  Breadcrumbs: quiet(),
  Button: quiet(),
  MultiSelect: quiet('type filter'),
  PageHeader: quiet(),
  PageHeaderBackButton: quiet(),
  PageHeaderTitle: quiet(),
  TabButtons: quiet(),
  useKeyboardShortcut: (configs: ShortcutConfig[]) => shortcuts.push(...configs),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
}))
const picker = vi.hoisted(() => ({
  attrs: fromPartial<{
    open?: boolean
    mode?: string
    onChoose?: (parent: string, destination: string) => unknown
  }>({}),
}))
vi.doMock('../features/FolderPicker.vue', () => ({
  default: defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { attrs }) =>
      () => {
        picker.attrs = fromAny(attrs)
        return null
      },
  }),
}))
vi.doMock('../features/ViewSettings.vue', () => ({ default: quiet('view settings') }))
for (const part of [
  '../features/TemplatePicker.vue',
  '../features/RenameDialog.vue',
  '../features/CreateNodeDialog.vue',
  '../features/RecoveryNotice.vue',
  '../features/BatchOutcome.vue',
  '../features/uploads/DropOverlay.vue',
  './FilesPanel.vue',
]) {
  vi.doMock(part, () => ({ default: quiet() }))
}
vi.mock('@/platform/area-sidebar', () => ({ AreaSidebar: quiet(), openAreaSidebar: vi.fn() }))

const { default: FilesPage } = await import('./FilesPage.vue')

function node(name: string, title: string, extra: Partial<DriveNode> = {}): DriveNode {
  return {
    name,
    title,
    kind: 'file',
    parent_node: 'folder-1',
    root: 'root',
    state: 'Active',
    trash_root: null,
    trashed_at: null,
    size: 10,
    mime: 'image/png',
    url: null,
    content_doctype: null,
    content_docname: null,
    is_template: 0,
    owner: {
      id: 'me@example.com',
      full_name: 'Me',
      user_image: null,
      email: null,
      is_guest: false,
    },
    creation: null,
    modified: null,
    content_modified: null,
    access: { role: 40 },
    ...extra,
  }
}

const spreadsheets: DocumentTypeDefinition = {
  key: 'sheets',
  contentDoctype: 'Sheet',
  newLabel: () => 'Spreadsheet',
  icon: 'sheets',
  loadSurface: async () => quiet(),
}

let unmount: (() => void) | null = null
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  server.nodes = new Map(
    [
      node('folder-1', 'Talks', { kind: 'folder', parent_node: 'root', mime: null }),
      node('a', 'a.png'),
      node('b', 'b.png'),
      node('c', 'c.png'),
      node('photos', 'Photos', { kind: 'folder', parent_node: 'folder-5', mime: null }),
    ].map((row) => [row.name, row]),
  )
})
afterEach(() => {
  unmount?.()
  unmount = null
  server.recents = []
  server.calls = []
  server.folderRole = 30
  server.download = null
  server.polls = []
  server.nextCursor = null
  server.gate = null
  server.detailGate = null
  server.detailRefusal = null
  server.searchGate = null
  server.listGate = null
  notificationsArrive = Promise.resolve()
  held = null
  server.refusal = null
  server.batchFailures = []
  vi.useRealTimers()
  feedback.toasts.length = 0
  feedback.confirm.mockClear()
  listing.rows = []
  listing.menu = null
  listing.focused = null
  listing.revealed = []
  listing.highlighted = []
  listing.missing = false
  shortcuts.length = 0
  uploads.upload.mockReset()
  dialogs.showDetails.mockClear()
  dialogs.share.mockClear()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

let notificationsArrive = Promise.resolve()
let held: { path: string; by: 'beforeEach' | 'beforeResolve'; until: Promise<void> } | null = null

async function mount(
  path: string,
  history = createMemoryHistory(),
  guestFrame?: GuestFrame,
): Promise<{ root: HTMLElement; router: Router }> {
  const router = createRouter({
    history,
    routes: [
      { path: '/drive', component: { render: () => null } },
      {
        path: '/drive/recent',
        name: 'files-recent',
        component: FilesPage,
        props: { destination: 'recent' },
      },
      { path: '/drive/starred', component: FilesPage, props: { destination: 'starred' } },
      { path: '/drive/trash', component: FilesPage, props: { destination: 'trash' } },
      { path: '/drive/f/:node/:slug?', component: FilesPage, props: { destination: 'folder' } },
      { path: '/d/:node/:slug?', component: { render: () => null } },
      {
        path: '/notifications',
        component: async () => {
          await notificationsArrive
          return { render: () => null }
        },
      },
    ],
  })
  for (const hook of ['beforeEach', 'beforeResolve'] as const) {
    router[hook](async (to) => {
      if (held?.by === hook && to.path === held.path) {
        await held.until
      }
    })
  }
  await router.push(path)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(RouterView) })
  app.use(router)
  app.provide(DOCUMENT_TYPES_KEY, [spreadsheets])
  if (guestFrame) app.provide(GUEST_FRAME_KEY, guestFrame)
  app.mount(root)
  unmount = () => app.unmount()
  return { root, router }
}

const titles = () => listing.rows.map((row) => row.title)
function menuItem(row: string, label: string) {
  const shown = listing.rows.find((candidate) => candidate.name === row)
  if (!shown || !listing.menu) return undefined
  return listing
    .menu(shown)
    .flatMap((group) => group.options)
    .find((item) => item.label === label)
}

function menuOf(root: HTMLElement, trigger: string): string[] {
  const menu = root.querySelector(`[aria-label="${trigger}"]`)?.closest('[data-menu]')
  return [...(menu?.querySelectorAll(':scope > [role="menuitem"]') ?? [])].map(
    (item) => item.textContent ?? '',
  )
}
function choose(root: HTMLElement, trigger: string, option: string) {
  const menu = root.querySelector(`[aria-label="${trigger}"]`)?.closest('[data-menu]')
  const items = [...(menu?.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]') ?? [])]
  items.find((item) => item.textContent === option)?.click()
}

describe('A guest refused an open folder', () => {
  const notFound = () =>
    new TransportError({
      type: 'DriveNotFound',
      status: 404,
      message: 'Drive node folder-1 was not found',
      details: {},
    })
  const frame = () => ({ requireSignIn: vi.fn(), reportUnavailableLink: vi.fn() })

  it('is told the share link no longer works when they opened the folder through one', async () => {
    driveLinks.seed('L0000000000000000000a1', 'folder-1')
    onTestFinished(() => driveLinks.clear())
    server.detailRefusal = notFound()
    const guestFrame = frame()

    await mount('/drive/f/folder-1', createMemoryHistory(), guestFrame)

    await vi.waitFor(() => expect(guestFrame.reportUnavailableLink).toHaveBeenCalled())
    expect(guestFrame.requireSignIn).not.toHaveBeenCalled()
  })

  it('is asked to sign in when they hold no share link for it', async () => {
    server.detailRefusal = notFound()
    const guestFrame = frame()

    await mount('/drive/f/folder-1', createMemoryHistory(), guestFrame)

    await vi.waitFor(() => expect(guestFrame.requireSignIn).toHaveBeenCalled())
    expect(guestFrame.reportUnavailableLink).not.toHaveBeenCalled()
  })
})

describe("The open folder's menu", () => {
  it('offers its row actions, and leaves the folder it moves to Trash', async () => {
    server.folderRole = 40
    server.nodes.set(
      'folder-7',
      node('folder-7', 'Archive', { kind: 'folder', parent_node: 'root', mime: null }),
    )
    const { root, router } = await mount('/drive/f/folder-7/archive')
    await vi.waitFor(() => expect(menuOf(root, 'More file actions')).toContain('Rename'))

    const offered = menuOf(root, 'More file actions')
    expect(offered).toEqual(
      expect.arrayContaining(['Details', 'Rename', 'Move', 'Star', 'Move to trash']),
    )
    expect(offered).not.toContain('Open')
    expect(offered).not.toContain('Select')

    choose(root, 'More file actions', 'Move to trash')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/drive'))
    expect(server.nodes.get('folder-7')?.state).toBe('Trashed')
    expect(feedback.toasts.at(-1)?.message).toMatch(/^Moved .*Archive.* to Trash$/)
  })
})

describe('New', () => {
  const newSpreadsheet = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === 'Spreadsheet',
    )

  it('creates one spreadsheet with the default title and opens it, however often it is clicked', async () => {
    server.folderRole = 40
    const { root, router } = await mount('/drive/f/folder-9/drafts')
    await vi.waitFor(() => expect(newSpreadsheet(root)).toBeDefined())

    newSpreadsheet(root)?.click()
    newSpreadsheet(root)?.click()

    await vi.waitFor(() => expect(router.currentRoute.value.path).toMatch(/^\/d\//))
    const created = server.calls.filter((call) => call.id === 'node_create.create_document')
    expect(created).toHaveLength(1)
    expect(created[0]?.input).toMatchObject({
      parent_node: 'folder-9',
      content_doctype: 'Sheet',
      title: 'Untitled spreadsheet',
    })
    expect(router.currentRoute.value.query.new).toBe('1')
  })

  it('offers no From template when no document type has templates', async () => {
    server.folderRole = 40
    const { root } = await mount('/drive/f/folder-9/drafts')
    await vi.waitFor(() => expect(newSpreadsheet(root)).toBeDefined())

    const labels = [...root.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)
    expect(labels).not.toContain('From template')
  })

  const newButtons = (root: HTMLElement) => [...root.querySelectorAll('[label="New"]')]
  for (const [role, shows] of [
    [30, true],
    [10, false],
  ] as const) {
    it(`keeps its room unseen while the folder loads, then ${shows ? 'shows it' : 'drops it'} for role ${role}`, async () => {
      let answer = () => {}
      server.detailGate = new Promise((resolve) => (answer = resolve))
      server.folderRole = role
      const { root } = await mount(`/drive/f/loading-${role}/drafts`)
      await vi.waitFor(() => expect(newButtons(root)).not.toHaveLength(0))
      expect(newButtons(root).every((button) => button.classList.contains('invisible'))).toBe(true)

      answer()

      const seen = () => newButtons(root).map((button) => !button.classList.contains('invisible'))
      await vi.waitFor(() => expect(seen()).toEqual(shows ? [true] : []))
    })
  }
})

describe('Recent', () => {
  const newButton = (root: HTMLElement) => root.querySelector<HTMLElement>('[label="New"]')

  it('offers New on Recent filtered to one document type, and creates and opens that type', async () => {
    const { root, router } = await mount('/drive/recent?type=spreadsheet')
    await vi.waitFor(() => expect(newButton(root)).not.toBeNull())

    newButton(root)?.click()
    newButton(root)?.click()

    await vi.waitFor(() => expect(router.currentRoute.value.path).toMatch(/^\/d\//))
    const created = server.calls.filter((call) => call.id === 'node_create.create_document')
    expect(created).toHaveLength(1)
    expect(created[0]?.input).toMatchObject({ parent_node: 'root', content_doctype: 'Sheet' })
    expect(router.currentRoute.value.query.new).toBe('1')
  })

  it('offers no New on Recent without a type, or with a type that has no creator', async () => {
    const plain = await mount('/drive/recent')
    await vi.waitFor(() => expect(plain.root.querySelector('.files-search')).not.toBeNull())
    expect(newButton(plain.root)).toBeNull()
    plain.router.push('/drive/recent?type=pdf')
    await vi.waitFor(() => expect(plain.router.currentRoute.value.query.type).toBe('pdf'))
    expect(newButton(plain.root)).toBeNull()
  })

  it('removes an item from Recent from its row menu', async () => {
    server.recents = ['a', 'b', 'c']
    await mount('/drive/recent')
    await vi.waitFor(() => expect(titles()).toEqual(['a.png', 'b.png', 'c.png']))

    await menuItem('b', 'Remove from Recent')?.onClick()

    await vi.waitFor(() => expect(titles()).toEqual(['a.png', 'c.png']))
    expect(server.calls.filter((call) => call.id === 'view_clear_recents')).toEqual([
      { id: 'view_clear_recents', input: { nodes: ['b'] } },
    ])
  })

  it('removes a selection from Recent in one request', async () => {
    server.recents = ['a', 'b', 'c']
    const { root } = await mount('/drive/recent')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    menuItem('a', 'Select')?.onClick()
    menuItem('c', 'Select')?.onClick()
    await nextTick()
    const remove = [...root.querySelectorAll('div')].find(
      (element) => element.getAttribute('label') === 'Remove from Recent',
    )
    remove?.click()

    await vi.waitFor(() => expect(titles()).toEqual(['b.png']))
    expect(server.calls.find((call) => call.id === 'view_clear_recents')?.input).toEqual({
      nodes: ['a', 'c'],
    })
  })

  it('is not offered in a folder', async () => {
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    expect(menuItem('a', 'Remove from Recent')).toBeUndefined()
  })
})

describe('Show in folder', () => {
  const inTalks = {
    parent_node: 'folder-1',
    breadcrumbs: [
      { name: 'root', title: 'My files', kind: 'root', role: 50 },
      { name: 'folder-1', title: 'Talks', kind: 'folder', role: 50 },
    ],
  }
  function starred(...rows: DriveNode[]) {
    for (const row of rows) server.nodes.set(row.name, row)
    server.recents = rows.map((row) => row.name)
    return mount('/drive/starred')
  }

  it('opens a starred item’s folder with the item focused and highlighted', async () => {
    const { router } = await starred(node('a', 'a.png', inTalks))
    await vi.waitFor(() => expect(menuItem('a', 'Show in folder')).toBeDefined())

    menuItem('a', 'Show in folder')?.onClick()

    await vi.waitFor(() => expect(listing.highlighted).toEqual(['a']))
    expect(router.currentRoute.value.path).toBe('/drive/f/folder-1/talks')
    expect(feedback.toasts).toEqual([])
  })

  it('says so when the folder no longer has the item', async () => {
    listing.missing = true
    await starred(node('b', 'b.png', inTalks))
    await vi.waitFor(() => expect(menuItem('b', 'Show in folder')).toBeDefined())

    menuItem('b', 'Show in folder')?.onClick()

    await vi.waitFor(() => expect(feedback.toasts).toHaveLength(1))
    expect(feedback.toasts[0]).toMatchObject({
      kind: 'info',
      message: 'Opened Talks. The item is no longer in it.',
    })
  })

  it('is not offered without a trail to the folder, or in the folder itself', async () => {
    await starred(node('c', 'c.png', { breadcrumbs: [] }))
    await vi.waitFor(() => expect(titles()).toEqual(['c.png']))
    expect(menuItem('c', 'Show in folder')).toBeUndefined()

    unmount?.()
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    expect(menuItem('a', 'Show in folder')).toBeUndefined()
  })
})

describe('opening a file', () => {
  async function openedLocation(router: Router, row: string) {
    await vi.waitFor(() => expect(menuItem(row, 'Open')).toBeDefined())
    await menuItem(row, 'Open')?.onClick()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toMatch(/^\/d\//))
    return openingLocation(router.options.history.state)
  }

  it('names the open folder for the preview header to show while it loads', async () => {
    const { router } = await mount('/drive/f/folder-1/talks')

    expect(await openedLocation(router, 'a')).toBe('Talks')
  })

  it('names the folder from the trail where the list shows locations', async () => {
    server.nodes.set('r', {
      ...node('r', 'r.png'),
      breadcrumbs: [
        { name: 'root', title: 'My files', kind: 'root', role: 50 },
        { name: 'folder-1', title: 'Talks', kind: 'folder', role: 50 },
      ],
    })
    server.recents = ['r']
    const { router } = await mount('/drive/recent')

    expect(await openedLocation(router, 'r')).toBe('Talks')
  })

  it('names none when the file’s folder is not one the user can open', async () => {
    server.nodes.set('s', { ...node('s', 's.png', { parent_node: 'hidden' }), breadcrumbs: [] })
    server.recents = ['s']
    const { router } = await mount('/drive/starred')

    expect(await openedLocation(router, 's')).toBeNull()
  })
})

describe('back from a file preview', () => {
  async function backFromPreview(last: string) {
    const { router } = await mount('/drive/f/folder-1/talks', createWebHistory())
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    await router.push('/d/a/a-png')
    rememberShown('/drive/f/folder-1/talks', last)
    router.back()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/drive/f/folder-1/talks'))
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  it('focuses the row of the last file the preview showed, without a highlight', async () => {
    await backFromPreview('c')
    expect(listing.revealed).toEqual(['c'])
    expect(listing.highlighted).toEqual([])
  })
})

describe('Sort', () => {
  const orders = () =>
    server.calls.filter((call) => call.id === 'node_children').map((call) => call.input.order_by)

  it('reads a folder of My files by name when the saved sort is Owner', async () => {
    await mount('/drive/f/folder-1/talks?sort=owner')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    expect(orders()).toEqual(['title'])
  })
})

describe('The type filter and view settings', () => {
  function shown(root: HTMLElement) {
    return [...root.querySelectorAll<HTMLElement>('[data-part]')].map((part) => part.dataset.part)
  }

  it('stay out of an empty Trash from its first frame', async () => {
    server.listGate = new Promise(() => {})
    const { root } = await mount('/drive/trash')
    await vi.waitFor(() => expect(expansions('view_list')).toHaveLength(1))
    await nextTick()

    expect(root.querySelector('[aria-label="Search all files"]')).not.toBeNull()
    expect(shown(root)).toEqual([])
  })

  it('stay while another folder loads, and go once it comes back empty', async () => {
    server.nodes.set('d', node('d', 'd.png', { parent_node: 'folder-12' }))
    const { root, router } = await mount('/drive/f/folder-12/notes')
    await vi.waitFor(() => expect(titles()).toEqual(['d.png']))
    expect(shown(root)).toEqual(['type filter', 'view settings'])

    const { promise, resolve: answer } = Promise.withResolvers<void>()
    server.listGate = promise
    await router.push('/drive/f/folder-14/empty')
    await vi.waitFor(() =>
      expect(server.calls).toContainEqual({
        id: 'node_children',
        input: expect.objectContaining({ node: 'folder-14' }),
      }),
    )
    await nextTick()
    expect(shown(root)).toEqual(['type filter', 'view settings'])

    answer()
    await vi.waitFor(() => expect(shown(root)).toEqual([]))
  })
})

const expansions = (id: string) =>
  server.calls.filter((call) => call.id === id).map((call) => call.input.expand)

describe('Listing expansions', () => {
  it('asks for each row’s audience and each folder’s total in a folder', async () => {
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    expect(expansions('node_children')).toEqual(['access,audience,contents_size'])
  })

  it('asks for access without audiences or totals in Trash', async () => {
    await mount('/drive/trash')
    await vi.waitFor(() => expect(expansions('view_list')).toHaveLength(1))

    expect(expansions('view_list')).toEqual(['access'])
  })
})

describe('A row menu in Trash', () => {
  it('starts with Restore and ends with Delete forever', async () => {
    await mount('/drive/trash')
    await vi.waitFor(() => expect(listing.menu).not.toBeNull())
    const trashed = node('t', 'Old.png', {
      state: 'Trashed',
      trash_root: 't',
      trashed_at: '2026-01-02T03:04:05Z',
      access: { role: DRIVE_ROLES.manage },
    })

    const labels = (listing.menu?.(trashed) ?? []).flatMap((group) =>
      group.options.map((option) => option.label),
    )
    expect(labels[0]).toBe('Restore')
    expect(labels.at(-1)).toBe('Delete forever')
  })
})

describe('Details', () => {
  it('opens from a row menu', async () => {
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    await menuItem('b', 'Details')?.onClick()

    expect(dialogs.showDetails).toHaveBeenCalledWith('b')
  })
})

function paste(
  items: Array<{ kind: string; type: string; file?: File }>,
  on: EventTarget = window,
) {
  const event = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
    clipboardData: {
      items: items.map((item) => ({ ...item, getAsFile: () => item.file ?? null })),
    },
  })
  on.dispatchEvent(event)
  return event
}
const screenshot = () => new File(['png'], 'image.png', { type: 'image/png' })

async function opened(folder: string) {
  await vi.waitFor(() =>
    expect(server.calls.some((call) => call.id === 'node_get' && call.input.node === folder)).toBe(
      true,
    ),
  )
  await new Promise((resolve) => setTimeout(resolve))
}

describe('Pasting an image', () => {
  it('uploads it into the open folder', async () => {
    await mount('/drive/f/folder-2/drafts')
    await opened('folder-2')

    const image = screenshot()
    const event = paste([
      { kind: 'string', type: 'text/plain' },
      { kind: 'file', type: 'image/png', file: image },
    ])

    expect(event.defaultPrevented).toBe(true)
    expect(uploads.upload).toHaveBeenCalledWith(
      { files: [{ file: image }], folders: [] },
      { parent: 'folder-2', root: 'root' },
    )
  })

  it('leaves text, and a paste into a field, alone', async () => {
    const { root } = await mount('/drive/f/folder-3/drafts')
    await opened('folder-3')

    paste([{ kind: 'string', type: 'text/plain' }])
    const field = root.appendChild(document.createElement('input'))
    paste([{ kind: 'file', type: 'image/png', file: screenshot() }], field)

    expect(uploads.upload).not.toHaveBeenCalled()
  })

  it('uploads nothing into a folder the user cannot upload to', async () => {
    server.folderRole = 10
    await mount('/drive/f/folder-4/drafts')
    await opened('folder-4')

    const event = paste([{ kind: 'file', type: 'image/png', file: screenshot() }])

    expect(event.defaultPrevented).toBe(false)
    expect(uploads.upload).not.toHaveBeenCalled()
  })
})

const preparing = {
  name: 'download-1',
  title: 'Photos.zip',
  status: 'Preparing',
  delivery: 'Inbox',
  size: null,
  expires_at: null,
  error: null,
  url: null,
}

describe('Downloading a folder', () => {
  async function download() {
    const assign = vi.fn()
    await mount('/drive/f/folder-5/drafts')
    await vi.waitFor(() => expect(titles()).toEqual(['Photos']))
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    await menuItem('photos', 'Download')?.onClick()
    return assign
  }

  it('keeps a toast on the page until the zip is ready, then downloads it', async () => {
    const url = '/api/suite/drive/downloads/download-1/content'
    server.download = () => preparing
    server.polls = [preparing, { ...preparing, status: 'Ready', size: 2048, url }]
    const assign = vi.fn()
    await mount('/drive/f/folder-5/drafts')
    await vi.waitFor(() => expect(titles()).toEqual(['Photos']))
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    vi.useFakeTimers({ toFake: ['setTimeout'] })

    const downloading = menuItem('photos', 'Download')?.onClick()
    await vi.advanceTimersByTimeAsync(2000)

    expect(server.calls.filter((call) => call.id === 'download_start')).toEqual([
      { id: 'download_start', input: { nodes: ['photos'] } },
    ])
    expect(assign).not.toHaveBeenCalled()
    expect(feedback.toasts).toEqual([
      {
        kind: 'loading',
        message: 'Preparing “Photos” for download',
        options: {
          id: 'download-1',
          description:
            'The download starts here when the zip is ready. You will also get a notification.',
        },
      },
    ])

    await vi.advanceTimersByTimeAsync(2000)
    await downloading

    expect(assign).toHaveBeenCalledWith(url)
    expect(feedback.toasts[1]).toEqual({
      kind: 'success',
      message: 'Downloading “Photos”',
      options: { id: 'download-1', description: '2 KB', duration: 5000 },
    })
    await vi.waitFor(() =>
      expect(
        server.calls.filter((call) => call.id === 'notifications_read.notification_names'),
      ).toEqual([
        { id: 'notifications_read.notification_names', input: { notifications: ['notice-1'] } },
      ]),
    )
  })

  it('waits on the page for a zip asked for through a share link, then downloads it', async () => {
    const url = '/api/suite/drive/downloads/download-1/content'
    server.download = () => ({ ...preparing, delivery: 'Page' })
    server.polls = [
      { ...preparing, delivery: 'Page' },
      { ...preparing, delivery: 'Page', status: 'Ready', size: 2048, url },
    ]
    const assign = vi.fn()
    await mount('/drive/f/folder-5/drafts')
    await vi.waitFor(() => expect(titles()).toEqual(['Photos']))
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    vi.useFakeTimers({ toFake: ['setTimeout'] })

    const downloading = menuItem('photos', 'Download')?.onClick()
    await vi.advanceTimersByTimeAsync(4000)
    await downloading

    expect(server.calls.filter((call) => call.id === 'download_get')).toHaveLength(2)
    expect(assign).toHaveBeenCalledWith(url)
    expect(feedback.toasts.map((shown) => shown.kind)).toEqual(['loading', 'success'])
    expect(feedback.toasts[0]?.options?.description).toBe(
      'The download starts here when the zip is ready',
    )
  })

  it('downloads a zip that is already ready at once', async () => {
    const url = '/api/suite/drive/downloads/download-1/content'
    server.download = () => ({ ...preparing, status: 'Ready', size: 2048, url })

    const assign = await download()

    expect(assign).toHaveBeenCalledWith(url)
    expect(feedback.toasts).toEqual([])
  })

  it('shows the reason when Drive refuses the download', async () => {
    const reason = 'Only active Drive items can be downloaded'
    server.download = () => {
      throw new TransportError({ type: 'DriveConflict', status: 409, message: reason, details: {} })
    }

    await download()

    expect(feedback.toasts).toEqual([
      { kind: 'error', message: 'Could not download “Photos”', options: { description: reason } },
    ])
  })
})

describe('A selection', () => {
  async function select(...names: string[]): Promise<HTMLElement> {
    const { root } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    for (const name of names) menuItem(name, 'Select')?.onClick()
    await nextTick()
    return root
  }
  function bulkButton(root: HTMLElement, label: string): HTMLElement | undefined {
    return [...root.querySelectorAll<HTMLElement>('div')].find(
      (element) => element.getAttribute('label') === label,
    )
  }

  it('downloads as one zip in one request', async () => {
    server.download = () => ({ ...preparing, title: 'Talks.zip' })
    const root = await select('a', 'c')

    bulkButton(root, 'Download')?.click()

    await vi.waitFor(() => expect(feedback.toasts).toHaveLength(1))
    expect(server.calls.filter((call) => call.id === 'download_start')).toEqual([
      { id: 'download_start', input: { nodes: ['a', 'c'] } },
    ])
    expect(feedback.toasts[0]).toMatchObject({
      kind: 'loading',
      message: 'Preparing 2 items for download',
    })
  })

  it('leads with the count, and gives one item its row menu without Select', async () => {
    server.folderRole = 40
    const root = await select('a')

    const count = [...root.querySelectorAll('span')].find(
      (span) => span.textContent === '1 selected',
    )
    const move = bulkButton(root, 'Move')
    expect(count && move && count.compareDocumentPosition(move)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    const offered = menuOf(root, 'More actions')
    expect(offered).toEqual(expect.arrayContaining(['Rename', 'Details', 'Move to trash']))
    expect(offered).not.toContain('Select')

    menuItem('c', 'Select')?.onClick()
    await nextTick()
    expect(menuOf(root, 'More actions')).toEqual([])
  })

  it('stays when a sheet or dialog over the page takes its own history entry back', async () => {
    const root = await select('a', 'c')
    const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }))

    history.pushState(history.state, '')
    history.back()
    await popped
    await nextTick()

    expect(root.textContent).toContain('2 selected')
  })

  it('lets go of a row trashed from its own menu, so the bar does not count what has left', async () => {
    server.folderRole = 40
    const root = await select('a')

    choose(root, 'More actions', 'Move to trash')

    await vi.waitFor(() => expect(server.nodes.get('a')?.state).toBe('Trashed'))
    await vi.waitFor(() => expect(root.textContent).not.toContain('1 selected'))
  })

  it('lets go of a row moved from its own menu, and keeps the rest of the selection', async () => {
    server.folderRole = 40
    const root = await select('a', 'c')
    expect(root.textContent).toContain('2 selected')

    menuItem('a', 'Move')?.onClick()
    await nextTick()
    await picker.attrs.onChoose?.('folder-2', 'Archive')

    await vi.waitFor(() => expect(server.nodes.get('a')?.parent_node).toBe('folder-2'))
    await vi.waitFor(() => expect(root.textContent).toContain('1 selected'))
  })

  it('stars every item, then offers to unstar them all', async () => {
    const root = await select('a', 'c')

    bulkButton(root, 'Star')?.click()

    await vi.waitFor(() => expect(bulkButton(root, 'Unstar')).toBeDefined())
    const starred = server.calls.filter((call) => call.id === 'node_put_favourite')
    expect(starred.map((call) => call.input.node).sort()).toEqual(['a', 'c'])

    bulkButton(root, 'Unstar')?.click()

    await vi.waitFor(() => expect(bulkButton(root, 'Star')).toBeDefined())
    const unstarred = server.calls.filter((call) => call.id === 'node_delete_favourite')
    expect(unstarred.map((call) => call.input.node).sort()).toEqual(['a', 'c'])
  })

  describe('moved to Trash', () => {
    const trashed = () =>
      [...server.nodes.values()].flatMap((row) => (row.state === 'Trashed' ? [row.name] : []))

    it('asks first for two or more items, from the bar and from the Delete key', async () => {
      const root = await select('a', 'c')
      feedback.confirm.mockResolvedValueOnce(false)

      bulkButton(root, 'Move to trash')?.click()
      await vi.waitFor(() => expect(feedback.confirm).toHaveBeenCalledOnce())
      expect(feedback.confirm.mock.calls[0]?.[0]).toMatchObject({
        title: 'Move 2 items to trash?',
        destructive: true,
      })
      await nextTick()
      expect(trashed()).toEqual([])

      press('Delete')
      await vi.waitFor(() => expect(trashed()).toEqual(['a', 'c']))
      expect(feedback.confirm).toHaveBeenCalledTimes(2)
      expect(feedback.toasts.at(-1)?.message).toBe('Moved 2 items to Trash')
    })

    it('moves one item at once, with Undo', async () => {
      const root = await select('b')

      bulkButton(root, 'Move to trash')?.click()

      await vi.waitFor(() => expect(trashed()).toEqual(['b']))
      expect(feedback.confirm).not.toHaveBeenCalled()
      expect(feedback.toasts.at(-1)?.message).toBe('Moved “<b>b.png</b>” to Trash')
    })
  })
})

describe('Keyboard shortcuts', () => {
  function pressNamed(description: string) {
    const shortcut = shortcuts.find((candidate) => candidate.description === description)
    shortcut?.handler(new KeyboardEvent('keydown', { cancelable: true }))
  }
  function type(...letters: string[]) {
    for (const key of letters) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))
    }
  }

  it('run the item the menus show for them', async () => {
    for (const name of ['x', 'y', 'z']) {
      server.nodes.set(
        name,
        node(name, `${name}.png`, { parent_node: 'folder-6', access: { role: 50 } }),
      )
    }
    const { root } = await mount('/drive/f/folder-6/drafts')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    menuItem('x', 'Select')?.onClick()
    await nextTick()

    type('s')
    expect(dialogs.share.mock.calls[0]?.[0]).toBe('x')

    pressNamed('Select all')
    await nextTick()
    expect(root.textContent).toContain('3 selected')

    pressNamed('Move selected items to Trash')
    await vi.waitFor(() =>
      expect(server.calls.find((call) => call.id === 'node_batch')?.input).toEqual({
        nodes: ['x', 'y', 'z'],
        patch: { state: 'Trashed' },
      }),
    )
  })

  it('open a view by its route', async () => {
    const { router } = await mount('/drive/f/folder-7/drafts')

    type('g', 'r')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/drive/recent'))
  })
})

describe('Select on a touch screen', () => {
  const bar = (root: HTMLElement) =>
    [...root.querySelectorAll('span')].find((span) => /select/i.test(span.textContent ?? ''))
      ?.textContent
  const button = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll<HTMLElement>('div')].find(
      (element) => element.getAttribute('label') === label,
    )

  it('starts selecting with nothing checked, and the bar waits for a choice', async () => {
    const { root } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    await vi.waitFor(() => expect(menuOf(root, 'More file actions')).toContain('Select'))
    expect(menuOf(root, 'More file actions')).not.toContain('Select rows')

    choose(root, 'More file actions', 'Select')
    await nextTick()

    expect(bar(root)).toBe('Select items')
    expect(button(root, 'Move')?.hasAttribute('disabled')).toBe(true)
    expect(button(root, 'Move to trash')?.hasAttribute('disabled')).toBe(true)

    menuItem('b', 'Select')?.onClick()
    await nextTick()
    expect(bar(root)).toBe('1 selected')
  })
})

describe('Two files selected on a view link', () => {
  it('offers neither Move nor Move to trash, in the bar, the menu or the keys', async () => {
    for (const name of ['v1', 'v2']) {
      server.nodes.set(
        name,
        node(name, `${name}.png`, {
          parent_node: 'folder-8',
          access: { role: 10, via_link: '$LINK:V000000000000000000001' },
        }),
      )
    }
    const { root } = await mount('/drive/f/folder-8/shared')
    await vi.waitFor(() => expect(titles()).toHaveLength(2))
    menuItem('v1', 'Select')?.onClick()
    menuItem('v2', 'Select')?.onClick()
    await nextTick()
    expect(root.textContent).toContain('2 selected')

    const labels = [...root.querySelectorAll('[label]')].map((item) => item.getAttribute('label'))
    expect(labels).toContain('Download')
    expect(labels).not.toContain('Move')
    expect(labels).not.toContain('Move to trash')
    const menu = listing.menu!(listing.rows[0]!)
      .flatMap((group) => group.options)
      .map((item) => item.label)
    expect(menu).toContain('Download')
    expect(menu).not.toContain('Move')
    expect(menu).not.toContain('Move to trash')
    shortcuts
      .find((candidate) => candidate.description === 'Move selected items to Trash')
      ?.handler(new KeyboardEvent('keydown', { cancelable: true }))
    await nextTick()
    expect(server.calls.filter((call) => call.id === 'node_batch')).toEqual([])
  })
})

describe('Select all in a folder with more to load', () => {
  const bar = (root: HTMLElement) =>
    [...root.querySelectorAll('span')].find((span) => /selected$/.test(span.textContent ?? ''))
      ?.textContent
  async function selectAll(folder = 'folder-1'): Promise<HTMLElement> {
    server.nextCursor = 'more'
    const { root } = await mount(`/drive/f/${folder}/talks`)
    await vi.waitFor(() => expect(menuOf(root, 'More file actions')).toContain('Select all'))
    choose(root, 'More file actions', 'Select all')
    await nextTick()
    return root
  }

  it('says that only the loaded items are selected', async () => {
    expect(bar(await selectAll())).toBe('3 loaded items selected')
  })

  it('refuses to download more than 200 items in one zip', async () => {
    for (let index = 0; index < 201; index++) {
      const name = `big-${index}`
      server.nodes.set(name, node(name, `${name}.png`, { parent_node: 'folder-big' }))
    }
    const root = await selectAll('folder-big')

    const download = [...root.querySelectorAll<HTMLElement>('div')].find(
      (element) => element.getAttribute('label') === 'Download',
    )
    download?.click()

    await vi.waitFor(() => expect(feedback.toasts).toHaveLength(1))
    expect(feedback.toasts[0]).toMatchObject({
      kind: 'error',
      message: 'Download up to 200 items at a time',
    })
    expect(server.calls.filter((call) => call.id === 'download_start')).toEqual([])
  })
})

describe('Trash and move before Drive answers', () => {
  let release: () => void = () => {}
  beforeEach(() => {
    server.gate = new Promise((resolve) => (release = resolve))
  })
  const refused = () =>
    new TransportError({ type: 'DriveForbidden', status: 403, message: 'Not allowed', details: {} })

  it('takes a trashed row out at once, and puts it back with the error when Drive refuses', async () => {
    server.refusal = refused()
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toEqual(['a.png', 'b.png', 'c.png']))

    const trashing = Promise.resolve(menuItem('b', 'Move to trash')?.onClick())

    await vi.waitFor(() => expect(titles()).toEqual(['a.png', 'c.png']))
    release()
    await expect(trashing).rejects.toThrow('Not allowed')
    expect(titles()).toEqual(['a.png', 'b.png', 'c.png'])
    await vi.waitFor(() =>
      expect(feedback.toasts).toContainEqual(
        expect.objectContaining({ kind: 'error', message: 'Not allowed' }),
      ),
    )
  })

  it('leaves a picker opened meanwhile alone, and reports the move it finished', async () => {
    server.folderRole = 40
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    menuItem('a', 'Move')?.onClick()
    await nextTick()
    const moving = picker.attrs.onChoose?.('folder-2', 'Archive')
    await nextTick()
    expect(picker.attrs.open).toBe(false)

    menuItem('c', 'Make a copy')?.onClick()
    await nextTick()
    expect(picker.attrs).toMatchObject({ open: true, mode: 'copy' })

    release()
    await moving
    await nextTick()

    expect(picker.attrs).toMatchObject({ open: true, mode: 'copy' })
    expect(feedback.toasts.at(-1)?.message).toBe('Moved “<b>a.png</b>” to <b>Archive</b>')
  })

  it('takes a selection out at once, and brings back only the items that failed', async () => {
    server.nodes.set('d', node('d', 'd.png'))
    server.nodes.set('e', node('e', 'e.png'))
    server.batchFailures = ['b', 'd']
    const { root } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(5))
    for (const name of ['a', 'b', 'c', 'd', 'e']) menuItem(name, 'Select')?.onClick()
    await nextTick()

    const trash = [...root.querySelectorAll<HTMLElement>('div')].find(
      (element) => element.getAttribute('label') === 'Move to trash',
    )
    trash?.click()

    await vi.waitFor(() => expect(titles()).toEqual([]))
    release()
    await vi.waitFor(() => expect(titles()).toEqual(['b.png', 'd.png']))
    expect(server.nodes.get('a')?.state).toBe('Trashed')
    expect(server.nodes.get('b')?.state).toBe('Active')
  })
})

describe('Keys', () => {
  it('moves the focused row to Trash with Delete, and Mod+Z brings it back', async () => {
    await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    listing.focused = listing.rows.find((row) => row.name === 'b')!

    press('Delete')
    await vi.waitFor(() => expect(server.nodes.get('b')?.state).toBe('Trashed'))
    expect(feedback.toasts.at(-1)?.message).toBe('Moved “<b>b.png</b>” to Trash')

    expect(press('Mod+Z').defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(server.nodes.get('b')?.state).toBe('Active'))
  })

  it('opens the parent folder with Alt+Up and asks it to show the folder the user left', async () => {
    const { router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))

    press('Alt+ArrowUp')

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/drive'))
    expect(router.options.history.state.reveal).toBe('folder-1')
  })
})

describe('Search', () => {
  const field = (root: HTMLElement) =>
    root.querySelector<HTMLInputElement>('input[aria-label="Search all files"]')!
  function type(root: HTMLElement, text: string) {
    field(root).value = text
    field(root).dispatchEvent(new Event('input'))
  }

  it('keeps text the user deleted while a slow search answers', async () => {
    let answer = () => {}
    server.searchGate = new Promise((resolve) => (answer = resolve))
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'report')
    await vi.advanceTimersByTimeAsync(300)
    expect(router.currentRoute.value.query.q).toBe('report')

    type(root, 'rep')
    answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(field(root).value).toBe('rep')

    await vi.advanceTimersByTimeAsync(300)
    expect(field(root).value).toBe('rep')
    expect(router.currentRoute.value.query.q).toBe('rep')
  })

  it('keeps typing that lands while the URL takes the term before it', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'rep')
    vi.advanceTimersByTime(300)
    type(root, 'report')
    await vi.advanceTimersByTimeAsync(0)
    expect(field(root).value).toBe('report')

    await vi.advanceTimersByTimeAsync(300)
    expect(field(root).value).toBe('report')
    expect(router.currentRoute.value.query.q).toBe('report')
  })

  function navigations(router: Router): string[] {
    const seen: string[] = []
    router.afterEach((to) => void seen.push(to.fullPath))
    return seen
  }

  it('clears at once with Escape, and leaves no search waiting', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks?q=old')
    await vi.waitFor(() => expect(field(root).value).toBe('old'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'report')
    field(root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(field(root).value).toBe('')
    expect(router.currentRoute.value.query.q).toBeUndefined()

    const later = navigations(router)
    await vi.advanceTimersByTimeAsync(300)
    expect(later).toEqual([])
    expect(field(root).value).toBe('')
  })

  it('clears at once with the clear button, and leaves no search waiting', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks?q=old')
    await vi.waitFor(() => expect(field(root).value).toBe('old'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'report')
    root.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(field(root).value).toBe('')
    expect(document.activeElement).toBe(field(root))
    expect(router.currentRoute.value.query.q).toBeUndefined()

    const later = navigations(router)
    await vi.advanceTimersByTimeAsync(300)
    expect(later).toEqual([])
    expect(field(root).value).toBe('')
  })

  function changesAsItLeaves(input: HTMLInputElement) {
    const removeChild = Node.prototype.removeChild
    const spy = vi.spyOn(Node.prototype, 'removeChild')
    spy.mockImplementation(function <T extends Node>(this: Node, child: T) {
      if (child.contains(input)) {
        input.dispatchEvent(new Event('change'))
      }

      return removeChild.call<Node, [T], T>(this, child)
    })
    onTestFinished(() => spy.mockRestore())
  }

  it('does not put a term typed just before leaving into the next page', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'report')
    changesAsItLeaves(field(root))
    await router.push('/d/doc-1/notes')
    await vi.advanceTimersByTimeAsync(300)

    expect(router.currentRoute.value.fullPath).toBe('/d/doc-1/notes')
  })

  it('does not carry a searched term to another place', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type(root, 'report')
    await vi.advanceTimersByTimeAsync(300)
    expect(router.currentRoute.value.query.q).toBe('report')

    field(root).dispatchEvent(new Event('change'))
    await router.push('/drive/recent')
    await vi.advanceTimersByTimeAsync(300)

    expect(router.currentRoute.value.fullPath).toBe('/drive/recent')
    expect(field(root).value).toBe('')
  })

  it('opens a page slow to load, over a term not yet searched', async () => {
    const { promise, resolve: arrive } = Promise.withResolvers<void>()
    notificationsArrive = promise
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'report')
    const opening = router.push('/notifications')
    await vi.advanceTimersByTimeAsync(300)
    arrive()
    await opening

    expect(router.currentRoute.value.fullPath).toBe('/notifications')
  })

  for (const [place, path, by] of [
    ['another page', '/notifications', 'beforeEach'],
    ['another folder', '/drive/f/folder-9/drafts', 'beforeResolve'],
  ] as const) {
    it(`opens ${place} a guard holds, over a term not yet searched`, async () => {
      const { promise, resolve: allow } = Promise.withResolvers<void>()
      held = { path, by, until: promise }
      const { root, router } = await mount('/drive/f/folder-1/talks')
      await vi.waitFor(() => expect(titles()).toHaveLength(3))
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

      type(root, 'report')
      const opening = router.push(path)
      await vi.advanceTimersByTimeAsync(300)
      allow()
      await opening

      expect(router.currentRoute.value.fullPath).toBe(path)
    })
  }

  it('goes back to the same term in another view, over a term not yet searched', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks?q=foo&view=list')
    await router.push('/drive/f/folder-1/talks?q=foo')
    await vi.waitFor(() => expect(field(root).value).toBe('foo'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    type(root, 'bar')
    router.back()
    await vi.advanceTimersByTimeAsync(0)
    expect(router.currentRoute.value.fullPath).toBe('/drive/f/folder-1/talks?q=foo&view=list')
    expect(field(root).value).toBe('foo')

    const later = navigations(router)
    await vi.advanceTimersByTimeAsync(300)
    expect(later).toEqual([])
    expect(field(root).value).toBe('foo')
  })

  it('shows the term of a page the user goes back to', async () => {
    const { root, router } = await mount('/drive/f/folder-1/talks')
    await vi.waitFor(() => expect(titles()).toHaveLength(3))
    await router.push('/drive/f/folder-1/talks?q=draft')
    await vi.waitFor(() => expect(field(root).value).toBe('draft'))
    await router.push('/drive/f/folder-1/talks?q=report')
    await vi.waitFor(() => expect(field(root).value).toBe('report'))

    router.back()

    await vi.waitFor(() => expect(field(root).value).toBe('draft'))
  })
})
