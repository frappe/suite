import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import type { NodeMovePreviewOutput, RootsDiscoverOutput } from '@/apps/drive/client/generated'
import { DRIVE_ROLES } from '@/apps/drive/client/types'
import { requireTestElement } from '@/platform/testing/dom'

import FilePicker from './FilePicker.vue'
import {
  canOpenFolder,
  destination,
  hasFolderToPick,
  itemsRoot,
  previewMoveAccess,
  type PickedItem,
  type PickerMode,
} from './folderPicker'
import FolderPicker from './FolderPicker.vue'

const toasts = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  toast: toasts,
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Avatar')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Breadcrumbs')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dialog')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ErrorMessage')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Skeleton')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TabButtons')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
}))

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const movePreview = vi.hoisted(
  () =>
    (answer: Partial<NodeMovePreviewOutput>): NodeMovePreviewOutput => ({
      gains: [],
      losses: [],
      mover: { role_before: 50, role_after: 50, gains: false, loses: false },
      new_owner: null,
      changes_closed_items: false,
      can_move_back: true,
      ...answer,
    }),
)

const net = vi.hoisted(() => {
  const folder = (
    name: string,
    title: string,
    parent: string | null,
    breadcrumbs: Array<{ name: string; title: string; kind: string; role: number }>,
  ) => ({
    name,
    title,
    kind: fromPartial<string>('folder'),
    parent_node: parent,
    root: 'mine',
    state: 'Active',
    trash_root: null,
    trashed_at: null,
    size: 0,
    mime: fromPartial<string | null>(null),
    url: null,
    content_doctype: fromPartial<string | null>(null),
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
    access: { role: 50 },
    breadcrumbs,
  })
  const top = { name: 'mine', title: 'Aanya', kind: 'folder', role: 50 }
  const nodes = new Map([
    ['mine', folder('mine', 'Aanya', null, [])],
    ['projects', folder('projects', 'Projects', 'mine', [top])],
    ['archive', folder('archive', 'Archive', 'mine', [top])],
    ['paged', folder('paged', 'Paged', 'mine', [top])],
    [
      'launch',
      folder('launch', 'Launch', 'projects', [
        top,
        { name: 'projects', title: 'Projects', kind: 'folder', role: 50 },
      ]),
    ],
    [
      'assets',
      folder('assets', 'Assets', 'launch', [
        top,
        { name: 'projects', title: 'Projects', kind: 'folder', role: 50 },
        { name: 'launch', title: 'Launch', kind: 'folder', role: 50 },
      ]),
    ],
    [
      'brief',
      { ...folder('brief', 'Brief.pdf', 'launch', []), kind: 'file', mime: 'application/pdf' },
    ],
    [
      'notes',
      {
        ...folder('notes', 'Notes', 'launch', []),
        kind: 'document',
        mime: null,
        content_doctype: 'Writer Document',
      },
    ],
    [
      'ledger',
      {
        ...folder('ledger', 'Ledger', 'launch', []),
        kind: 'document',
        mime: null,
        content_doctype: 'Ledger Entry',
      },
    ],
  ])
  const pagedCrumbs = [top, { name: 'paged', title: 'Paged', kind: 'folder', role: 50 }]
  const pagedFirst = [
    {
      ...folder('draft-ledger', 'Draft Ledger', 'paged', pagedCrumbs),
      kind: 'document',
      mime: null,
      content_doctype: 'Ledger Entry',
    },
    {
      ...folder('draft-pdf', 'Draft.pdf', 'paged', pagedCrumbs),
      kind: 'file',
      mime: 'application/pdf',
    },
  ]
  const pagedSecond = [
    {
      ...folder('shared-notes', 'Shared notes', 'paged', pagedCrumbs),
      kind: 'document',
      mime: null,
      content_doctype: 'Writer Document',
    },
  ]
  const recentRows = [
    nodes.get('notes')!,
    {
      ...folder('sheet-doc', 'Budget', 'launch', []),
      kind: 'document',
      mime: null,
      content_doctype: 'Sheet',
    },
    {
      ...folder('drawing-doc', 'Sketch', 'mine', []),
      kind: 'document',
      mime: null,
      content_doctype: 'Drawing',
    },
    nodes.get('ledger')!,
    nodes.get('brief')!,
    nodes.get('paged')!,
  ]
  let pageGate: Promise<void> | null = null
  let secondPageRequests = 0
  const paging = {
    hold(gate: Promise<void>) {
      pageGate = gate
    },
    release() {
      pageGate = null
    },
    reset() {
      pageGate = null
      secondPageRequests = 0
    },
    get secondPageRequests() {
      return secondPageRequests
    },
  }
  const searches: string[] = []
  const previews = new Map<string, NodeMovePreviewOutput>([
    [
      'archive',
      movePreview({ gains: [{ principal: '$GROUP:Design', role_before: 0, role_after: 50 }] }),
    ],
    ['projects', movePreview({})],
  ])
  const refusals = new Set<string>()
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(status === 200 ? { data } : data), { status })
  const created: Array<{ kind: string; parent_node: string; title: string }> = []
  const ownRoots: RootsDiscoverOutput = {
    personal: { node: 'mine', title: 'Aanya' },
    organization: null,
  }
  const roots = { current: ownRoots }
  globalThis.fetch = async (url: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(String(url), 'http://drive.test')
    const path = pathname.replace('/api/suite/drive/', '')
    if (path === 'nodes' && init?.method === 'POST') {
      const input = fromPartial<(typeof created)[number]>(JSON.parse(String(init.body)))
      const parent = nodes.get(input.parent_node)!
      const name = `new-${created.push(input)}`
      const crumbs = [
        ...parent.breadcrumbs,
        { name: parent.name, title: parent.title, kind: 'folder', role: 50 },
      ]
      nodes.set(name, folder(name, input.title, parent.name, crumbs))
      previews.set(name, movePreview({}))
      return json(nodes.get(name))
    }
    if (path === 'roots') return json(roots.current)
    const into = new URL(String(url), 'http://drive.test').searchParams.get('parent_node')
    const moving = path.match(/^nodes\/([^/]+)\/move-preview$/)?.[1]
    const preview =
      moving && into ? (previews.get(`${moving}>${into}`) ?? previews.get(into)) : undefined
    if (moving === 'offline') return json({ errors: [{ type: 'ServerError', message: '' }] }, 500)
    if (moving && into && (refusals.has(into) || refusals.has(moving)))
      return json(
        { errors: [{ type: 'DriveForbidden', message: 'This move would change who has access' }] },
        403,
      )
    if (preview) return json(preview)
    if (path === 'views/recents') return json({ rows: recentRows, next_cursor: null })
    if (path === 'views/search') {
      const term = (searchParams.get('term') ?? '').toLowerCase()
      searches.push(term)
      return json({
        rows: recentRows.filter((row) => row.title.toLowerCase().includes(term)),
        next_cursor: null,
      })
    }
    const [, name, children] = path.match(/^nodes\/([^/]+)(\/children)?$/) ?? []
    const node = name ? nodes.get(name) : undefined
    if (node && !children) return json(node)
    if (name === 'paged' && children) {
      if (!searchParams.get('cursor')) return json({ rows: pagedFirst, next_cursor: 'page-2' })
      secondPageRequests += 1
      if (pageGate) await pageGate
      return json({ rows: pagedSecond, next_cursor: null })
    }
    const type = searchParams.get('type')
    if (node)
      return json({
        rows: [...nodes.values()].filter(
          (row) => row.parent_node === name && (!type || row.kind === type),
        ),
        next_cursor: null,
      })
    return json({ errors: [{ type: 'NotFound', message: path }] }, 404)
  }
  return { nodes, previews, refusals, created, paging, searches, roots }
})

const report = { name: 'report', parent_node: 'root', root: 'root' }
const archive = { name: 'archive', parent_node: 'root', root: 'root' }
const notes = { name: 'notes', parent_node: 'talk', root: 'root' }

describe('folder picker destinations', () => {
  it('does not open a folder that is being moved, so nothing moves into itself or its subfolders', () => {
    expect(canOpenFolder('move', [report, archive], 'archive')).toBe(false)
    expect(canOpenFolder('move', [report, archive], 'talk')).toBe(true)
  })

  it('opens every folder when copying or restoring', () => {
    expect(canOpenFolder('copy', [archive], 'archive')).toBe(true)
    expect(canOpenFolder('restore', [], 'archive')).toBe(true)
  })

  it('refuses to move items into the folder they are already in', () => {
    expect(destination('move', [report], 'root', DRIVE_ROLES.edit)).toEqual({
      status: 'refused',
      reason: 'The item is already in this folder.',
    })
    expect(destination('move', [report, archive], 'root', DRIVE_ROLES.edit)).toEqual({
      status: 'refused',
      reason: 'The items are already in this folder.',
    })
  })

  it('moves a mixed selection into the folder one of them is in', () => {
    expect(destination('move', [report, notes], 'root', DRIVE_ROLES.edit)).toEqual({
      status: 'allowed',
    })
  })

  it('copies into the folder the item is in', () => {
    expect(destination('copy', [report], 'root', DRIVE_ROLES.edit)).toEqual({ status: 'allowed' })
  })

  it('needs upload access on the folder', () => {
    expect(destination('move', [notes], 'root', DRIVE_ROLES.comment)).toEqual({
      status: 'refused',
      reason: 'You cannot add files to this folder.',
    })
    expect(destination('move', [notes], 'root', DRIVE_ROLES.upload)).toEqual({ status: 'allowed' })
  })

  it('waits for the folder access before deciding', () => {
    expect(destination('move', [report], 'root', undefined)).toEqual({ status: 'unknown' })
  })
})

describe('folder picker starting root', () => {
  const roots = {
    personal: { node: 'mine', title: 'My files' },
    organization: { node: 'org', title: 'Acme' },
  }
  const plan = { name: 'plan', parent_node: 'team', root: 'org' }
  const budget = { name: 'budget', parent_node: 'org', root: 'org' }
  const draft = { name: 'draft', parent_node: 'mine', root: 'mine' }

  it('opens on the root the items are in, wherever they were picked from', () => {
    expect(itemsRoot([plan, budget], roots)).toBe('organization')
    expect(itemsRoot([draft], roots)).toBe('personal')
  })

  it("has no starting root for a mixed selection or items in another user's root", () => {
    expect(itemsRoot([plan, draft], roots)).toBeNull()
    expect(itemsRoot([{ name: 'shared', parent_node: 'theirs', root: 'theirs' }], roots)).toBeNull()
    expect(itemsRoot([plan], { ...roots, organization: null })).toBeNull()
    expect(itemsRoot([], roots)).toBeNull()
  })

  it('offers the picker only to someone with a root to pick from, once their roots are known', () => {
    expect(hasFolderToPick(roots)).toBe(true)
    expect(hasFolderToPick({ personal: null, organization: roots.organization })).toBe(true)
    expect(hasFolderToPick({ personal: null, organization: null })).toBe(false)
    expect(hasFolderToPick(undefined)).toBe(true)
  })
})

describe('Folder picker', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => cleanup?.())

  function openPicker(props: {
    mode: PickerMode
    items: PickedItem[]
    folder?: string
    root?: string
    onChoose?: (node: string, title: string) => void
  }) {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({ setup: () => () => h(FolderPicker, { open: true, ...props }) })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }
  }

  function shownFolder(): string | undefined {
    return document
      .querySelector('ul[aria-label^="Folders in "]')
      ?.getAttribute('aria-label')
      ?.replace('Folders in ', '')
  }

  const report: PickedItem = { name: 'report', parent_node: 'launch', root: 'mine' }
  const notes: PickedItem = { name: 'notes', parent_node: 'archive', root: 'mine' }
  const projects = net.nodes.get('projects')
  if (!projects) throw new Error('Missing projects fixture')

  it('opens in the folder the item is in', async () => {
    openPicker({ mode: 'move', items: [report] })
    await vi.waitFor(() => expect(shownFolder()).toBe('Launch'))
    expect(document.body.textContent).toContain('The item is already in this folder.')
  })

  it('opens a selection from different folders in the folder the user is looking at', async () => {
    openPicker({ mode: 'move', items: [report, notes], folder: 'projects' })
    await vi.waitFor(() => expect(shownFolder()).toBe('Projects'))
  })

  it('opens at the top of My files when nothing says where to start', async () => {
    openPicker({ mode: 'move', items: [report, notes] })
    await vi.waitFor(() => expect(shownFolder()).toBe('My files'))
  })

  it('does not open inside a folder that is being moved', async () => {
    openPicker({ mode: 'move', items: [projects, notes], folder: 'launch' })
    await vi.waitFor(() => expect(shownFolder()).toBe('My files'))
  })

  it('says there is no folder to choose when none of the person’s roots can hold the items, instead of loading forever', async () => {
    openPicker({
      mode: 'copy',
      root: 'theirs',
      items: [{ name: 'brief', parent_node: 'theirs', root: 'theirs' }],
    })
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('You have no folders to choose from'),
    )
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })
})

describe('File picker', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => cleanup?.())

  const rowButton = (title: string) =>
    vi.waitFor(() => {
      const found = [...document.querySelectorAll('li button')].find((candidate) =>
        candidate.textContent?.includes(title),
      )
      if (!(found instanceof HTMLButtonElement)) throw new Error(`${title} is not listed`)
      return found
    })
  const actionButton = (label: string) =>
    requireTestElement(
      [...document.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      ),
      HTMLButtonElement,
    )

  it('opens folders and picks the file the user chose', async () => {
    const onChoose = vi.fn()
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup: () => () => h(FilePicker, { open: true, action: 'Insert', onChoose }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }

    ;(await rowButton('Projects')).click()
    ;(await rowButton('Launch')).click()
    expect(actionButton('Insert').disabled).toBe(true)
    ;(await rowButton('Brief.pdf')).click()
    await vi.waitFor(() => expect(actionButton('Insert').disabled).toBe(false))
    actionButton('Insert').click()

    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ name: 'brief' }))
  })
})

describe('File picker document types', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => {
    cleanup?.()
    net.paging.reset()
    net.searches.length = 0
  })

  const rowButton = (title: string) =>
    vi.waitFor(() => {
      const found = [...document.querySelectorAll('li button')].find((candidate) =>
        candidate.textContent?.includes(title),
      )
      if (!(found instanceof HTMLButtonElement)) throw new Error(`${title} is not listed`)
      return found
    })
  const actionButton = (label: string) =>
    requireTestElement(
      [...document.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === label,
      ),
      HTMLButtonElement,
    )

  it('lists only the supported document types when types are given', async () => {
    const onChoose = vi.fn()
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup: () => () =>
        h(FilePicker, {
          open: true,
          action: 'Share',
          doctypes: ['Writer Document', 'Sheet', 'Presentation', 'Drawing'],
          onChoose,
        }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }

    await vi.waitFor(() => actionButton('Browse').click())
    ;(await rowButton('Projects')).click()
    ;(await rowButton('Launch')).click()
    expect(await rowButton('Notes')).toBeDefined()
    const titles = [...document.querySelectorAll('li button')].map((button) => button.textContent)
    expect(titles).toHaveLength(2)
    expect(titles.some((title) => title?.includes('Notes'))).toBe(true)
    expect(titles.some((title) => title?.includes('Brief.pdf'))).toBe(false)
    expect(titles.some((title) => title?.includes('Ledger'))).toBe(false)
    ;(await rowButton('Notes')).click()
    await vi.waitFor(() => expect(actionButton('Share').disabled).toBe(false))
    actionButton('Share').click()

    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ name: 'notes' }))
  })

  it('offers recent documents and search of the supported types only', async () => {
    const onChoose = vi.fn()
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup: () => () =>
        h(FilePicker, {
          open: true,
          action: 'Share',
          doctypes: ['Writer Document', 'Sheet', 'Presentation', 'Drawing'],
          onChoose,
        }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }

    expect(await rowButton('Notes')).toBeDefined()
    expect(await rowButton('Budget')).toBeDefined()
    expect(await rowButton('Sketch')).toBeDefined()
    const recent = [...document.querySelectorAll('ul[aria-label="Documents"] li button')].map(
      (button) => button.textContent,
    )
    expect(recent).toHaveLength(3)
    expect(recent.some((title) => title?.includes('Ledger'))).toBe(false)
    expect(recent.some((title) => title?.includes('Brief.pdf'))).toBe(false)
    expect(recent.some((title) => title?.includes('Paged'))).toBe(false)
    ;(await rowButton('Notes')).click()
    const search = requireTestElement(
      document.querySelector('input[aria-label="Search documents"]'),
      HTMLInputElement,
    )
    search.value = 'sketch'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() =>
      expect(document.querySelectorAll('ul[aria-label="Documents"] li button')).toHaveLength(1),
    )
    expect(actionButton('Share').disabled).toBe(true)
    expect(net.searches).toContain('sketch')
    ;(await rowButton('Sketch')).click()
    await vi.waitFor(() => expect(actionButton('Share').disabled).toBe(false))
    actionButton('Share').click()

    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ name: 'drawing-doc' }))
  })

  it('keeps scanning later pages for a supported document instead of showing the folder empty', async () => {
    let releasePage = () => {}
    net.paging.hold(
      new Promise<void>((resolve) => {
        releasePage = resolve
      }),
    )
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup: () => () =>
        h(FilePicker, {
          open: true,
          action: 'Share',
          doctypes: ['Writer Document', 'Sheet', 'Presentation', 'Drawing'],
        }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }

    await vi.waitFor(() => actionButton('Browse').click())
    ;(await rowButton('Paged')).click()
    await vi.waitFor(() => expect(actionButton('Load more')).toBeDefined())
    await nextTick()
    expect(document.body.textContent).not.toContain('Nothing in this folder')
    await vi.waitFor(() => expect(net.paging.secondPageRequests).toBe(1))
    releasePage()
    expect(await rowButton('Shared notes')).toBeDefined()
  })
})

describe('Moving into a folder that widens access', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => {
    cleanup?.()
  })

  function moveInto(onChoose: (node: string) => void, mode: PickerMode = 'move') {
    const root = document.createElement('div')
    document.body.appendChild(root)
    const report: PickedItem = { name: 'report', parent_node: 'mine', root: 'mine' }
    const app = createApp({
      setup: () => () => h(FolderPicker, { open: true, mode, items: [report], onChoose }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }
  }

  const pressMoveHere = (folder: string) => pressChoose(folder, 'Move here')

  async function pressChoose(folder: string, action: string) {
    const row = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('li button')].find(
        (candidate) => candidate.textContent?.trim() === folder,
      )
      if (!(found instanceof HTMLButtonElement)) throw new Error(`${folder} is not listed`)
      return found
    })
    row.click()
    const button = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === action && !candidate.disabled,
      )
      if (!found) throw new Error(`${action} is not ready`)
      return found
    })
    button.click()
  }

  function pressInConfirmation(label: string) {
    const button = [...confirmation().querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === label,
    )
    if (!button) throw new Error(`${label} is not in the confirmation`)
    button.click()
  }

  function confirmation() {
    const found = [...document.querySelectorAll('[role="dialog"]')].find((dialog) =>
      /(Move|Restore) to “/.test(dialog.textContent ?? ''),
    )
    if (!found) throw new Error('The confirmation is not open')
    return found
  }

  it('lists who gets access and does not move when the user cancels', async () => {
    const chosen = vi.fn()
    moveInto(chosen)
    await pressMoveHere('Archive')

    const row = await vi.waitFor(() => {
      const found = confirmation().querySelector('li')
      if (!found) throw new Error('Nobody is listed')
      return found
    })
    expect(row.textContent).toContain('People in Design')
    expect(row.textContent).toContain('Can manage')
    expect(confirmation().textContent).toContain('Move to “Archive”?')
    pressInConfirmation('Cancel')
    await Promise.resolve()
    expect(chosen).not.toHaveBeenCalled()
  })

  it('moves once the user confirms', async () => {
    const chosen = vi.fn()
    moveInto(chosen)
    await pressMoveHere('Archive')

    await vi.waitFor(() => confirmation())
    pressInConfirmation('Move')
    await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith('archive', 'Archive', true))
  })

  it('asks before restoring too, and shows why a folder is refused', async () => {
    const chosen = vi.fn()
    moveInto(chosen, 'restore')
    await pressChoose('Archive', 'Restore here')
    await vi.waitFor(() => confirmation())
    pressInConfirmation('Restore')
    await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith('archive', 'Archive', true))
    cleanup?.()

    net.refusals.add('projects')
    const refused = vi.fn()
    moveInto(refused)
    await pressMoveHere('Projects')
    await vi.waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith('This move would change who has access'),
    )
    expect(refused).not.toHaveBeenCalled()
    net.refusals.clear()
  })

  it('offers no undo when the server says the item could not move back', async () => {
    const lost = { role_before: 50, role_after: 40, gains: false, loses: true }
    const owner = {
      id: 'theo@example.com',
      full_name: 'Theo Park',
      user_image: null,
      email: null,
      is_guest: false,
    }
    const kept = net.previews.get('projects')!
    for (const [answer, shown] of [
      [{ mover: lost, can_move_back: false }, 'YouCan edit'],
      [{ new_owner: owner, can_move_back: false }, 'Theo ParkOwner'],
    ] as const) {
      net.previews.set('projects', movePreview(answer))
      const chosen = vi.fn()
      moveInto(chosen)
      await pressMoveHere('Projects')
      await vi.waitFor(() => confirmation())
      expect(confirmation().querySelector('ul')?.textContent?.replace(/\s+/g, '')).toContain(
        shown.replace(/\s+/g, ''),
      )
      pressInConfirmation('Move')
      await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith('projects', 'Projects', false))
      cleanup?.()
    }
    net.previews.set('projects', kept)
  })

  it('shows what one item ends with when a principal both gains and loses on it', async () => {
    const kept = net.previews.get('projects')!
    const cat = { principal: '$GROUP:Cat', role_before: 10, role_after: 0 }
    const bob = { principal: '$GROUP:Bob', role_before: 20, role_after: 40 }
    const opened = { principal: '$LINK', role_before: 0, role_after: 10 }
    const closed = { principal: '$LINK', role_before: 10, role_after: 0 }
    net.previews.set(
      'projects',
      movePreview({ gains: [bob, opened], losses: [cat, { ...bob, role_before: 50 }, closed] }),
    )
    moveInto(vi.fn())
    await pressMoveHere('Projects')
    await vi.waitFor(() => confirmation())
    pressInConfirmation('See 1 more')
    await nextTick()
    const rows = [...confirmation().querySelectorAll('li')].map((row) => row.textContent)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatch(/People in Bob.*Can edit/s)
    expect(rows[1]).toMatch(/Anyone with a share link.*Varies by link/s)
    expect(rows[2]).toMatch(/People in Cat.*No access/s)
    net.previews.set('projects', kept)
  })

  it('shows two rows, groups first, and the rest on request', async () => {
    const kept = net.previews.get('projects')!
    const gains = ['bob', 'dan', 'eve', '$GROUP:Design'].map((principal) => ({
      principal,
      role_before: 0,
      role_after: 40,
    }))
    const losses = [{ principal: 'cat', role_before: 10, role_after: 0 }]
    net.previews.set('projects', movePreview({ gains, losses }))
    moveInto(vi.fn())
    await pressMoveHere('Projects')
    await vi.waitFor(() => confirmation())
    const names = () =>
      [...confirmation().querySelectorAll('li span[title]')].map((name) => name.textContent?.trim())
    expect(names()).toEqual(['People in Design', 'bob'])
    pressInConfirmation('See 3 more')
    await nextTick()
    expect(names()).toEqual(['People in Design', 'bob', 'dan', 'eve', 'cat'])
    net.previews.set('projects', kept)
  })

  it('moves without asking when nobody gains access', async () => {
    const chosen = vi.fn()
    moveInto(chosen)
    await pressMoveHere('Projects')

    await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith('projects', 'Projects', true))
    expect(document.body.textContent).not.toContain('Access after moving')
  })
})

describe('move access change', () => {
  const person = {
    id: 'theo@example.com',
    full_name: 'Theo Park',
    user_image: null,
    email: null,
    is_guest: false,
  }

  async function moveAccessChange(answers: NodeMovePreviewOutput[], workspace: string) {
    const items = answers.map((answer, index) => {
      net.previews.set(`item-${index}>target`, answer)
      return { name: `item-${index}` }
    })
    return (await previewMoveAccess(items, 'target', workspace)).change
  }

  it('lists each principal once with the most it gains or loses, and never shows a link token', async () => {
    const change = await moveAccessChange(
      [
        movePreview({
          gains: [{ principal: '$LINK', role_before: 0, role_after: 10 }],
          losses: [{ principal: '$GROUP:Design', role_before: 40, role_after: 20 }],
        }),
        movePreview({
          gains: [
            { principal: person.id, role_before: 20, role_after: 20, person },
            { principal: '$LINK', role_before: 0, role_after: 40 },
          ],
          losses: [{ principal: '$GROUP:Design', role_before: 40, role_after: 0 }],
        }),
      ],
      '',
    )
    expect(change?.rows.map(({ label, access }) => [label, access])).toEqual([
      ['Anyone with a share link', { kind: 'role', role: 40, lasts: null }],
      ['Theo Park', { kind: 'role', role: 20, lasts: 'longer' }],
      ['People in Design', { kind: 'role', role: 0, lasts: null }],
    ])
    expect(change?.own).toBeNull()
  })

  it('says access varies by item only when people end up with different access', async () => {
    const gained = { principal: '$GROUP:Design', role_before: 20, role_after: 40 }
    const lost = { ...gained, role_before: 50 }
    const shut = { ...gained, role_before: 50, role_after: 0 }
    const access = async (...answers: Partial<NodeMovePreviewOutput>[]) =>
      (await moveAccessChange(answers.map(movePreview), ''))?.rows[0]?.access
    const edit = { kind: 'role', role: 40, lasts: null }
    expect(await access({ gains: [gained] }, { losses: [shut] })).toEqual({
      kind: 'varies',
      by: 'item',
    })
    expect(await access({ gains: [gained] }, { losses: [lost] })).toEqual(edit)
    const newLink = { principal: '$LINK', role_before: 0, role_after: 40 }
    const oldLink = { principal: '$LINK', role_before: 40, role_after: 0 }
    expect(await access({ gains: [newLink], losses: [oldLink] }, { gains: [newLink] })).toEqual({
      kind: 'varies',
      by: 'link',
    })
    expect(await access({ gains: [gained], losses: [lost] })).toEqual(edit)
  })

  it('names org and public access as the share dialog does', async () => {
    const gains = [
      { principal: '$PUBLIC', role_before: 0, role_after: 10 },
      { principal: '$GENERAL', role_before: 0, role_after: 20 },
    ]
    const unnamed = await moveAccessChange([movePreview({ gains })], '')
    expect(unnamed?.rows.map(({ label }) => label)).toEqual([
      'Everyone in your organization',
      'Public on the web',
    ])
    const named = await moveAccessChange([movePreview({ gains })], 'Northwind')
    expect(named?.rows.map(({ label }) => label)).toEqual([
      'Everyone at Northwind',
      'Public on the web',
    ])
  })

  it("reports the mover's own change, the lowest role first", async () => {
    const mover = (role_before: number, role_after: number) =>
      movePreview({
        mover: {
          role_before,
          role_after,
          gains: role_after > role_before,
          loses: role_after < role_before,
        },
      })
    const dropped = await moveAccessChange([mover(20, 50), mover(50, 40), mover(50, 20)], '')
    expect(dropped?.own).toEqual({ kind: 'role', role: 20, lasts: null })
    const raised = await moveAccessChange([mover(20, 40), mover(50, 50)], '')
    expect(raised?.own).toEqual({ kind: 'role', role: 40, lasts: null })
  })

  it('is null only when the move changes nothing', async () => {
    expect(await moveAccessChange([movePreview({})], '')).toBeNull()
    expect(await moveAccessChange([movePreview({ new_owner: person })], '')).toMatchObject({
      newOwner: person,
    })
    expect(await moveAccessChange([movePreview({ changes_closed_items: true })], '')).toMatchObject(
      { changesClosedItems: true },
    )
  })
})

describe('previewing several items', () => {
  const preview = (...names: string[]) =>
    previewMoveAccess(
      names.map((name) => ({ name })),
      'archive',
      '',
    )
  afterEach(() => net.refusals.clear())

  it('leaves out a refused item, so the move can go on with the rest and report it', async () => {
    net.refusals.add('theirs')
    const { change } = await preview('theirs', 'mine')
    expect(change?.rows.map(({ label }) => label)).toContain('People in Design')
  })

  it('fails when every item is refused, or when a check fails for another reason', async () => {
    net.refusals.add('theirs')
    await expect(preview('theirs')).rejects.toThrow('This move would change who has access')
    await expect(preview('mine', 'offline')).rejects.toThrow()
  })
})

describe('New folder in the picker', () => {
  let cleanup: (() => void) | undefined
  afterEach(() => cleanup?.())

  it('creates a folder where the picker is and opens it, so the item can move there', async () => {
    const chosen = vi.fn()
    const report: PickedItem = { name: 'report', parent_node: 'launch', root: 'mine' }
    const root = document.createElement('div')
    document.body.appendChild(root)
    const app = createApp({
      setup: () => () =>
        h(FolderPicker, { open: true, mode: 'move', items: [report], onChoose: chosen }),
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }
    const button = (label: string) =>
      vi.waitFor(() => {
        const found = document.querySelector<HTMLButtonElement>(
          `button[aria-label="${label}"]:not(:disabled)`,
        )
        if (!found) throw new Error(`${label} is not ready`)
        return found
      })

    ;(await button('New folder')).click()
    const name = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('input[aria-label="Folder name"]')
      if (!found) throw new Error('The name field is not open')
      return found
    })
    expect(name.value).toBe('Untitled folder')
    name.value = 'Drafts'
    name.dispatchEvent(new Event('input'))
    name.form?.requestSubmit()

    const moveHere = await vi.waitFor(() => {
      const found = [...document.querySelectorAll('button')].find(
        (candidate) => candidate.textContent?.trim() === 'Move here' && !candidate.disabled,
      )
      if (!found) throw new Error('Move here is not ready')
      return found
    })
    expect(net.created).toEqual([{ kind: 'folder', parent_node: 'launch', title: 'Drafts' }])
    expect(document.body.textContent).toContain('No folders inside')
    moveHere.click()
    await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith('new-1', 'Drafts', true))
  })
})
