import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref, type App } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { DOCUMENT_TYPES_KEY } from '@/platform/contracts'
import { TransportError } from '@/platform/transport'

import type { ContentShare } from '../composables/useContentShare'
import { useGridLayout, type GridLayout } from '../composables/useGridLayout'
import { provideMeetingStage } from '../composables/useMeetingStage'
import ContentShareTile from './ContentShareTile.vue'

const drive = vi.hoisted(() => ({
  opened: new Array<string>(),
  disposed: 0,
  remembered: new Array<string>(),
  refreshed: new Array<string | undefined>(),
  roleByToken: new Map<string, number>(),
  refuse: false,
  states: new Array<{ value: string }>(),
  mounts: 0,
  unmounts: 0,
}))

vi.mock('@/apps/drive', async () => {
  const { ref } = await import('vue')
  return {
    driveNodeRoute: (node: string) => ({ path: `/d/${node}` }),
    rememberDriveLink: (token: string) => drive.remembered.push(token),
    openDocumentSession: async (node: string) => {
      drive.opened.push(node)
      if (drive.refuse) {
        throw new TransportError({ type: 'DriveNotFound', message: 'no', status: 404 })
      }
      const state = ref<string>('Active')
      const token = drive.remembered.at(-1)
      const access = ref<{ role?: number }>({
        role: (token && drive.roleByToken.get(token)) ?? 40,
      })
      drive.states.push(state)
      return fromPartial<DocumentSession>({
        nodeId: node,
        state,
        access,
        refreshAccess: async (nextToken?: string | null) => {
          drive.refreshed.push(nextToken ?? undefined)
          const role = nextToken ? drive.roleByToken.get(nextToken) : undefined
          if (role !== undefined) access.value = { role }
        },
        dispose: () => (drive.disposed += 1),
      })
    },
  }
})
type MenuItem = {
  label: string
  description?: string
  selected?: boolean
  onClick: () => void
}
type MenuEntry = MenuItem | { group: string; options: MenuItem[] }
const dropdownPortal = vi.hoisted(() => ({ targets: new Array<unknown>() }))
const dropdownOptions = vi.hoisted(() => ({
  menus: new Map<number, MenuEntry[]>(),
}))
const menuItems = (entries: MenuEntry[]) =>
  entries.flatMap((entry) => ('group' in entry ? entry.options : [entry]))
const menuWith = (label: string) =>
  menuItems(
    [...dropdownOptions.menus.values()].find((entries) =>
      menuItems(entries).some((item) => item.label === label),
    ) ?? [],
  )
vi.mock('@/platform/feedback', async () => {
  const { defineComponent, h, onUnmounted } = await import('vue')
  return {
    Dropdown: defineComponent({
      props: ['options', 'portalTo'],
      setup(props, { slots }) {
        const id = dropdownOptions.menus.size
        onUnmounted(() => dropdownOptions.menus.delete(id))
        return () => {
          if (Array.isArray(props.options)) {
            dropdownOptions.menus.set(id, props.options)
          }
          dropdownPortal.targets.push(props.portalTo)
          return h('div', { 'data-dropdown': '' }, slots.default?.())
        }
      },
    }),
    toast: { error: vi.fn() },
  }
})
vi.mock('../composables/useContentShare', () => ({
  useContentShare: () => focus.controller,
}))
vi.mock('../composables/useE2EEState', () => ({
  useE2EEState: () => ({ isContextReady: ref(false) }),
}))

const focus = vi.hoisted(() => ({
  controller: {
    isSharer: { value: false },
    canStop: { value: false },
  },
}))

let app: App | null = null

afterEach(async () => {
  app?.unmount()
  app = null
  focus.controller.isSharer.value = false
  await nextTick()
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
  Object.assign(drive, {
    opened: [],
    disposed: 0,
    remembered: [],
    refreshed: [],
    roleByToken: new Map(),
    refuse: false,
    states: [],
    mounts: 0,
    unmounts: 0,
  })
})

function mounted(
  share: ContentShare,
  options: {
    pinned?: boolean
    interactive?: boolean
    grid?: GridLayout
    participants?: Record<string, { user_id: string; user_name: string; is_guest?: boolean }>
  } = {},
) {
  const props = reactive({
    share,
    pinned: options.pinned ?? true,
    interactive: options.interactive ?? true,
  })
  const root = document.createElement('div')
  const participants = ref(options.participants ?? {})
  app = createApp({
    setup() {
      if (options.grid || options.participants) {
        provideMeetingStage(
          fromPartial({
            grid: options.grid,
            participants,
          }),
        )
      }
      return () => h(ContentShareTile, props)
    },
  })
  const followed: Array<string | null> = []
  app.provide(DOCUMENT_TYPES_KEY, [
    fromPartial({
      contentDoctype: 'Writer Document',
      focusable: true,
      loadSurface: async () => ({
        props: ['session', 'follow'],
        emits: ['update:follow'],
        mounted() {
          drive.mounts += 1
        },
        unmounted() {
          drive.unmounts += 1
        },
        render(this: {
          session: DocumentSession
          follow: string | null
          $emit: (event: string, value: unknown) => void
        }) {
          followed.push(this.follow ?? null)
          const editable = (this.session.access?.value.role ?? 0) >= 40
          return h('div', {
            'data-surface': this.session.nodeId,
            'data-editable': String(editable),
            'data-follow': this.follow ?? '',
            onClick: () => this.$emit('update:follow', null),
          })
        },
      }),
    }),
  ])
  app.mount(root)
  return { props, root, followed, participants }
}

const settle = async () => {
  for (let tick = 0; tick < 5; tick++) await nextTick()
}

function shared(changes: Partial<ContentShare> = {}): ContentShare {
  return {
    name: 'share-1',
    version: 1,
    sharer: 'ana@example.com',
    sharer_name: 'Ana',
    node: 'node-1',
    content_doctype: 'Writer Document',
    title: 'Agenda',
    role: 'edit',
    granted: true,
    token: 'token-1',
    ...changes,
  }
}

describe('a shared document on the stage', () => {
  it('switches view and edit and rotates the link in place without remounting or disposing the session', async () => {
    drive.roleByToken = new Map([
      ['token-1', 40],
      ['token-2', 10],
      ['token-3', 10],
      ['token-4', 40],
    ])
    const { props, root } = mounted(shared())
    await settle()
    const surfaceEl = root.querySelector<HTMLElement>('[data-surface="node-1"]')!
    expect(surfaceEl.dataset.editable).toBe('true')
    expect(surfaceEl.dataset.follow).toBe('ana@example.com')

    surfaceEl.click()
    await settle()
    expect(surfaceEl.dataset.follow).toBe('')

    props.share = shared({ version: 2, role: 'view', token: 'token-2' })
    await settle()
    expect([
      drive.opened,
      drive.disposed,
      drive.mounts,
      drive.unmounts,
      drive.remembered.at(-1),
      drive.refreshed,
    ]).toEqual([['node-1'], 0, 1, 0, 'token-2', ['token-2']])
    expect(root.querySelector('[data-surface="node-1"]')).toBe(surfaceEl)
    expect(root.querySelector('[aria-label="Opening document"]')).toBeNull()
    expect(surfaceEl.dataset.editable).toBe('false')
    expect(surfaceEl.dataset.follow).toBe('')

    props.share = shared({ version: 3, role: 'view', token: 'token-3' })
    await settle()
    expect([drive.opened, drive.disposed, drive.mounts, drive.refreshed]).toEqual([
      ['node-1'],
      0,
      1,
      ['token-2', 'token-3'],
    ])
    expect(surfaceEl.dataset.editable).toBe('false')

    props.share = shared({ version: 4, role: 'edit', token: 'token-4' })
    await settle()
    expect([drive.opened, drive.disposed, drive.mounts, drive.unmounts, drive.refreshed]).toEqual([
      ['node-1'],
      0,
      1,
      0,
      ['token-2', 'token-3', 'token-4'],
    ])
    expect(root.querySelector('[data-surface="node-1"]')).toBe(surfaceEl)
    expect(surfaceEl.dataset.editable).toBe('true')
    expect(surfaceEl.dataset.follow).toBe('')
  })

  it('reopens the document when the shared node changes', async () => {
    const { props, root } = mounted(shared())
    await settle()
    const first = root.querySelector('[data-surface="node-1"]')
    expect(first).not.toBeNull()

    props.share = shared({ name: 'share-2', node: 'node-2', token: 'token-2' })
    await settle()
    expect([drive.opened, drive.disposed, drive.mounts, drive.unmounts]).toEqual([
      ['node-1', 'node-2'],
      1,
      2,
      1,
    ])
    expect(root.querySelector('[data-surface="node-2"]')).not.toBeNull()
  })

  it('tries again once a link arrives for a document it could not open', async () => {
    drive.refuse = true
    const { props, root } = mounted(shared({ granted: false, token: null }))
    await settle()
    expect(root.textContent).toContain('Ask Ana for access')

    drive.refuse = false
    props.share = shared({ version: 2 })
    await settle()
    expect(root.querySelector('[data-surface]')).not.toBeNull()
  })

  it('opens again when the first link arrives after an open session becomes refused', async () => {
    const { props } = mounted(shared({ granted: false, token: null }))
    await settle()
    expect(drive.opened).toEqual(['node-1'])
    drive.states[0]!.value = 'Refused'

    props.share = shared({ version: 2, granted: true, token: 'token-1' })
    await settle()

    expect([drive.opened, drive.remembered]).toEqual([['node-1', 'node-1'], ['token-1']])
  })

  it('marks only the document body, not the tile header, as the document surface', async () => {
    const { root } = mounted(shared())
    await settle()
    const region = root.querySelector('[data-content-share-document]')
    expect(region).not.toBeNull()
    expect(region?.contains(root.querySelector('button[aria-label="More actions"]'))).toBe(false)
    expect(root.querySelector('[data-content-share]')?.contains(region!)).toBe(true)
  })

  it('pins and unpins the document and toggles native fullscreen via the overflow menu', async () => {
    const grid = useGridLayout()
    grid.resetGridLayout()
    const { root } = mounted(shared(), { pinned: false, grid })
    await settle()
    expect(root.querySelector('[inert]')).not.toBeNull()

    root.querySelector<HTMLButtonElement>('button[aria-label="Pin document"]')!.click()
    await settle()
    expect(grid.pinnedTiles.value).toEqual([{ type: 'content', id: 'share-1' }])
    expect(root.querySelector('[inert]')).toBeNull()
    expect(root.querySelector('button[aria-label="More actions"]')).not.toBeNull()

    const tile = root.querySelector<HTMLElement>('[data-content-share="share-1"]')!
    const setFullscreen = (el: Element | null) => {
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: el })
      document.dispatchEvent(new Event('fullscreenchange'))
    }
    const requestFullscreen = vi.fn(async () => setFullscreen(tile))
    const exitFullscreen = vi.fn(async () => setFullscreen(null))
    tile.requestFullscreen = requestFullscreen
    document.exitFullscreen = exitFullscreen

    const action = (label: string) => menuWith(label).find((o) => o.label === label)!
    action('Fullscreen').onClick()
    await settle()
    expect(requestFullscreen).toHaveBeenCalledTimes(1)
    expect(root.querySelector('button[aria-label="More actions"]')).not.toBeNull()

    action('Exit fullscreen').onClick()
    await settle()
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
    expect(action('Fullscreen')).toBeDefined()

    action('Unpin document').onClick()
    await settle()
    expect(grid.pinnedTiles.value).toEqual([])
    expect(root.querySelector('[inert]')).not.toBeNull()
  })

  it('defaults to following the sharer and lets any signed-in participant be followed from the header', async () => {
    const { root, participants } = mounted(shared(), {
      participants: {
        'ana@example.com': { user_id: 'ana@example.com', user_name: 'Ana' },
        'bob@example.com': { user_id: 'bob@example.com', user_name: 'Bob' },
        'guest-1': { user_id: 'guest-1', user_name: 'Guest', is_guest: true },
      },
    })
    await settle()
    const follow = () => root.querySelector('[data-surface]')?.getAttribute('data-follow')
    const followMenu = () =>
      menuItems(
        [...dropdownOptions.menus.values()].find(
          (entries) => !menuItems(entries).some((item) => item.label === 'Unpin document'),
        ) ?? [],
      )
    const people = () => followMenu().map((o) => o.label)
    const sharing = () => followMenu().find((o) => o.description === 'Sharing')?.label
    const pick = (label: string) =>
      followMenu()
        .find((o) => o.label === label)!
        .onClick()
    const trigger = () =>
      root
        .querySelector('[aria-label^="Following"], [aria-label="Follow someone\'s view"]')!
        .getAttribute('aria-label')
    expect(follow()).toBe('ana@example.com')
    expect(trigger()).toBe('Following Ana')
    expect(people()).toEqual(['Following Ana', 'Bob'])
    expect(sharing()).toBe('Following Ana')
    expect(menuWith('Unpin document').map((o) => o.label)).not.toContain('Ana')
    expect(root.querySelector('.border-2')).toBeNull()

    pick('Bob')
    await settle()
    expect(follow()).toBe('bob@example.com')
    expect(trigger()).toBe('Following Bob')
    expect(people()).toEqual(['Following Bob', 'Ana'])
    expect(sharing()).toBe('Ana')

    pick('Following Bob')
    await settle()
    expect(follow()).toBe('')
    expect(trigger()).toBe("Follow someone's view")
    expect(people()).toEqual(['Ana', 'Bob'])
    pick('Ana')
    await settle()
    expect(follow()).toBe('ana@example.com')
    delete participants.value['ana@example.com']
    await settle()
    expect(follow()).toBe('')
  })

  it('opens the menu on the page, where the tile cannot clip it, and inside the tile in native fullscreen', async () => {
    focus.controller.isSharer.value = true
    const { root } = mounted(shared(), {
      participants: { 'eve@example.com': { user_id: 'eve@example.com', user_name: 'Eve' } },
    })
    await settle()
    const tile = root.querySelector('[data-content-share]')!
    const onPage = dropdownPortal.targets.at(-1)

    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: tile })
    document.dispatchEvent(new Event('fullscreenchange'))
    await settle()

    expect([onPage, dropdownPortal.targets.at(-1)]).toEqual([undefined, tile])
  })
})
