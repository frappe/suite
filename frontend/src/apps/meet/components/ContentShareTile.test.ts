import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref, type App } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { DOCUMENT_TYPES_KEY } from '@/platform/contracts'
import { TransportError } from '@/platform/transport'

import type { ContentShare } from '../composables/useContentShare'
import type { GridLayout, PinnedTile } from '../composables/useGridLayout'
import { provideMeetingStage } from '../composables/useMeetingStage'
import ContentShareTile from './ContentShareTile.vue'

const drive = vi.hoisted(() => ({
  opened: new Array<string>(),
  disposed: 0,
  remembered: new Array<string>(),
  refuse: false,
  states: new Array<{ value: string }>(),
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
      drive.states.push(state)
      return fromPartial<DocumentSession>({
        nodeId: node,
        state,
        dispose: () => (drive.disposed += 1),
      })
    },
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
    documentFocused: { value: false },
    focusDocument: (focused: boolean) => (focus.controller.documentFocused.value = focused),
  },
}))

let app: App | null = null

afterEach(() => {
  app?.unmount()
  app = null
  Object.assign(drive, { opened: [], disposed: 0, remembered: [], refuse: false, states: [] })
})

function mounted(
  share: ContentShare,
  options: { pinned?: boolean; interactive?: boolean; grid?: GridLayout } = {},
) {
  const props = reactive({
    share,
    pinned: options.pinned ?? true,
    interactive: options.interactive ?? true,
  })
  const root = document.createElement('div')
  app = createApp({
    setup() {
      if (options.grid) provideMeetingStage(fromPartial({ grid: options.grid }))
      return () => h(ContentShareTile, props)
    },
  })
  app.provide(DOCUMENT_TYPES_KEY, [
    fromPartial({
      contentDoctype: 'Writer Document',
      focusable: true,
      loadSurface: async () => ({ render: () => h('div', { 'data-surface': '' }) }),
    }),
  ])
  app.mount(root)
  return { props, root }
}

function gridLayout() {
  const pinnedTiles = ref<PinnedTile[]>([])
  return fromPartial<GridLayout>({
    pinnedTiles,
    pinTile: (type, id) => {
      if (!pinnedTiles.value.some((tile) => tile.type === type && tile.id === id)) {
        pinnedTiles.value.push({ type, id })
      }
    },
    unpinTile: (type, id) => {
      pinnedTiles.value = pinnedTiles.value.filter((tile) => tile.type !== type || tile.id !== id)
    },
  })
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
  it('reopens the document when the link rotates or the role changes', async () => {
    const { props } = mounted(shared())
    await settle()
    expect(drive.opened).toEqual(['node-1'])

    props.share = shared({ version: 2, token: 'token-2' })
    await settle()
    expect([drive.opened, drive.remembered.at(-1), drive.disposed]).toEqual([
      ['node-1', 'node-1'],
      'token-2',
      1,
    ])

    props.share = shared({ version: 3, token: 'token-3', role: 'view' })
    await settle()
    expect([drive.opened, drive.remembered.at(-1), drive.disposed]).toEqual([
      ['node-1', 'node-1', 'node-1'],
      'token-3',
      2,
    ])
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

  it('focuses on the document and back from its header', async () => {
    const { root } = mounted(shared())
    await settle()
    const toggle = () => root.querySelector<HTMLButtonElement>('button[aria-pressed]')!

    toggle().click()
    expect(focus.controller.documentFocused.value).toBe(true)
    toggle().click()
    expect(focus.controller.documentFocused.value).toBe(false)
  })

  it('opens again when a new link arrives after the old one was refused', async () => {
    const { props } = mounted(shared())
    await settle()
    drive.states[0]!.value = 'Refused'

    props.share = shared({ version: 2, token: 'token-2' })
    await settle()

    expect(drive.opened).toEqual(['node-1', 'node-1'])
  })

  it('marks only the document body, not the tile header, as the document surface', async () => {
    const { root } = mounted(shared())
    await settle()
    const region = root.querySelector('[data-content-share-document]')
    expect(region).not.toBeNull()
    expect(region?.contains(root.querySelector('button[aria-pressed]'))).toBe(false)
    expect(root.querySelector('[data-content-share]')?.contains(region!)).toBe(true)
  })

  it('clears the document focus when the document is unpinned', async () => {
    const grid = gridLayout()
    const { root } = mounted(shared(), { grid })
    await settle()
    root.querySelector<HTMLButtonElement>('button[aria-label="Pin document"]')!.click()
    await settle()
    root.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click()
    expect(focus.controller.documentFocused.value).toBe(true)

    root.querySelector<HTMLButtonElement>('button[aria-label="Unpin document"]')!.click()
    await settle()

    expect(focus.controller.documentFocused.value).toBe(false)
  })

  it('pins an unpinned document back onto the stage from its tile header', async () => {
    const grid = gridLayout()
    const { root } = mounted(shared(), { pinned: false, grid })
    await settle()
    const body = root.querySelector('[inert]')
    expect(body).not.toBeNull()

    root.querySelector<HTMLButtonElement>('button[aria-label="Pin document"]')!.click()
    await settle()

    expect(grid.pinnedTiles.value).toEqual([{ type: 'content', id: 'share-1' }])
    expect(root.querySelector('[inert]')).toBeNull()
    expect(root.querySelector('button[aria-label="Unpin document"]')).not.toBeNull()

    root.querySelector<HTMLButtonElement>('button[aria-label="Unpin document"]')!.click()
    await settle()

    expect(grid.pinnedTiles.value).toEqual([])
    expect(root.querySelector('[inert]')).not.toBeNull()
  })
})
