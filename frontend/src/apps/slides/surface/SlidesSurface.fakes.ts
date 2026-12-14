import { afterEach, beforeEach, expect, vi } from 'vitest'
import { createApp, defineComponent, h, ref, type Ref, type SetupContext } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import type { Doc } from 'yjs'

import type { DocumentSession, DocumentVersion } from '@/apps/drive'
import type { ConvertVersionOutput } from '@/apps/slides/client/generated'
import { translationPlugin } from '@/platform/translation'

const { fromPartial, fromAny } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const server = vi.hoisted(() => ({ fetch: vi.fn() }))
export const versionBytes = { current: new Uint8Array() }
interface VersionConversionFixture {
  answer: ConvertVersionOutput
}
export const versionConversion: VersionConversionFixture = { answer: {} }
interface ExportedFixture {
  slides: unknown[]
}
const exported = vi.hoisted((): ExportedFixture => ({ slides: [] }))
interface SignedIn {
  user: string | null
}
const signedIn = vi.hoisted((): SignedIn => ({ user: 'me@example.com' }))
interface VersionsPanelFixture {
  isOpen: boolean
  saveFirst: () => Promise<void>
  canRestore: boolean
  canSave: boolean
  reloads: number
  namings: number
  restoredByOther: unknown[]
  previewed: DocumentVersion | null
  preview: (version: DocumentVersion | null) => void
  restore: (version: DocumentVersion) => void
  download: (version: DocumentVersion) => void
  back: () => void
}
const versionsPanel = vi.hoisted((): VersionsPanelFixture => ({
  isOpen: false,
  saveFirst: async () => {},
  canRestore: false,
  canSave: false,
  reloads: 0,
  namings: 0,
  restoredByOther: [],
  previewed: null,
  preview: () => {},
  restore: () => {},
  download: () => {},
  back: () => {},
}))
const themeChange = vi.hoisted(() => ({
  create: (_theme: string) => {},
  update: (_theme: string) => {},
}))
interface TemplatesFixture {
  list: unknown[]
}
export const templates: TemplatesFixture = { list: [] }
interface SlideAdoptionFixture {
  held: Promise<void> | null
}
export const slideAdoption: SlideAdoptionFixture = { held: null }
const forgetTemplates = vi.hoisted(() => ({ run: () => {} }))
interface DriveComments {
  threads: unknown[]
  reads: number
  sent: unknown[][]
}
export const driveComments: DriveComments = { threads: [], reads: 0, sent: [] }
interface CommentPanelFixture {
  attrs: Record<string, unknown>
}
const commentPanel = vi.hoisted((): CommentPanelFixture => ({ attrs: {} }))
const collabRoom = vi.hoisted(() => ({
  open: vi.fn(async (): Promise<unknown> => ({ state: 'failed' })),
}))
interface SavedStatesFixture {
  byNode: Map<string, Doc | Error>
  reads: string[]
}
const savedStates = vi.hoisted((): SavedStatesFixture => ({ byNode: new Map(), reads: [] }))
const realtime = await vi.hoisted(async () => {
  const { fakeSocket } = await import('@suite/collab-client/test-support')
  return { socket: fakeSocket({ answers: true }) }
})
export const fakeServer = { isFailingTemplates: false, opens: 0 }
interface DriveMediaFixture {
  byNode: Map<string, Array<{ node: string; url: string }>>
  reads: Array<{ node: string; links: string | null }>
}
export const driveMedia: DriveMediaFixture = { byNode: new Map(), reads: [] }

interface MenuEntry {
  label: string
  condition?: () => boolean
  onClick: () => void
  options?: MenuEntry[]
}

export const served = {
  node: 'node-1',
  owner: 'me@example.com',
  title: 'Quarterly plan',
  modified: 'M1',
  modified_by: 'me@example.com',
  is_composite: 0,
  theme: null,
  slides: [
    { clientId: 'c1', background: '#ffffffff', elements: [] },
    { clientId: 'c2', background: '#ffffffff', elements: [] },
  ],
}

vi.mock('@/api', async () => {
  const { createApiClient } = await import('@/platform/server-state')
  const { createTransport } = await import('@/platform/transport')
  const { api: slides } = await import('../client/api')
  const { registration } = await import('../client/policy')
  const { api: real } = await vi.importActual<typeof import('@/api')>('@/api')
  const engine = createApiClient(
    {
      slides: async () => registration,
      drive: async () => ({ policy: () => ({ effects: 'none' }) }),
    },
    { transport: createTransport({ fetch: server.fetch }) },
  )

  forgetTemplates.run = () => {
    engine.invalidate((reference) => reference.id === 'get_templates')
  }

  return { api: { slides, drive: real.drive }, ...engine }
})
vi.mock('modern-screenshot', () => ({
  domToWebp: async () => 'data:image/webp;base64,UklGRg==',
}))
vi.mock('frappe-ui', () => {
  const passthrough = {
    setup:
      (_: unknown, { slots }: SetupContext) =>
      () =>
        h('div', slots.default?.()),
  }
  return {
    ...Object.fromEntries(
      [
        'Badge',
        'Button',
        'Checkbox',
        'Combobox',
        'ContextMenu',
        'Dialog',
        'FileUploader',
        'Popover',
        'Select',
        'Skeleton',
        'Switch',
        'TabButtons',
        'TextInput',
        'Tooltip',
      ].map((name) => [name, passthrough]),
    ),
    Dropdown: {
      props: { options: { type: Array, default: () => [] } },
      setup:
        (props: { options: MenuEntry[] }, { slots }: SetupContext) =>
        () =>
          h('div', [
            slots.default?.(),
            ...props.options
              .flatMap((entry) => entry.options ?? [entry])
              .filter((option) => option.condition?.() !== false)
              .map((option) => h('button', { onClick: option.onClick }, option.label)),
          ]),
    },
    FileUploadHandler: class {},
    dialog: Object.assign(vi.fn(), { confirm: vi.fn(), danger: vi.fn() }),
    toast: {
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
      success: vi.fn(),
      dismiss: vi.fn(),
    },
    useKeyboardShortcut: vi.fn(),
    usePageMeta: vi.fn(),
  }
})
vi.mock('@/platform/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform/session')>()
  return {
    ...original,
    useSession: () => ({
      ...original.useSession(),
      user: {
        get value() {
          return signedIn.user ? { id: signedIn.user } : null
        },
      },
    }),
  }
})
const warms = vi.hoisted((): Promise<void>[] => [])
vi.mock('@/apps/slides/stores/offlineCopy', async (importOriginal) => {
  const store = await importOriginal<typeof import('@/apps/slides/stores/offlineCopy')>()
  function warmOfflineCopyAssets(id: string) {
    const warm = store.warmOfflineCopyAssets(id)
    warms.push(warm)
    return warm
  }

  return { ...store, warmOfflineCopyAssets }
})
const visits = vi.hoisted(() => ({
  remember: vi.fn((_id: string) => Promise.resolve()),
  cancel: vi.fn(),
}))
vi.mock('@/apps/slides/stores/visitedCopies', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/slides/stores/visitedCopies')>()),
  rememberVisit: visits.remember,
  cancelVisit: visits.cancel,
}))
vi.mock('@/platform/collab', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/platform/collab')>()
  const { watchRooms } = await import('@suite/collab-client')
  return {
    ...real,
    openCollabRoom: collabRoom.open,
    watchConversion: (keys: string[], onTold: () => void) =>
      watchRooms(realtime.socket, keys, 'suite_collab_converted', onTold),
    readSavedDocument: async (options: Parameters<typeof real.readSavedDocument>[0]) => {
      const saved = savedStates.byNode.get(options.nodeId)
      if (!saved) {
        return real.readSavedDocument(options)
      }

      savedStates.reads.push(options.nodeId)
      if (saved instanceof Error) {
        throw saved
      }

      return saved
    },
  }
})
vi.mock('@/apps/slides/router', () => ({
  router: { currentRoute: { value: { params: {}, query: {} } }, replace: vi.fn() },
}))
vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  documentSessionUrls: () => [],
  DriveDocumentHeader: {
    props: { recoverable: Boolean, viewOnly: Boolean },
    emits: ['download-changes'],
    setup:
      (props: { recoverable: boolean; viewOnly: boolean }, { slots, emit }: SetupContext) =>
      () =>
        h('header', { 'data-view-only': props.viewOnly }, [
          slots.actions?.(),
          slots.menu?.(),
          slots.primary?.(),
          h('button', {
            'data-download-changes': '',
            hidden: !props.recoverable,
            onClick: () => emit('download-changes'),
          }),
        ]),
  },
  DriveDocumentSidePanel: {
    inheritAttrs: false,
    props: {
      panel: { type: String, default: null },
      previewedVersion: { type: Object, default: null },
      saveFirst: { type: Function, default: null },
      canRestoreVersion: Boolean,
      canSaveVersion: Boolean,
    },
    emits: ['update:previewedVersion', 'restoreVersion', 'downloadVersion', 'back'],
    setup(
      props: {
        panel: string | null
        previewedVersion: DocumentVersion | null
        saveFirst: () => Promise<void>
        canRestoreVersion: boolean
        canSaveVersion: boolean
      },
      { attrs, emit, expose }: SetupContext,
    ) {
      commentPanel.attrs = attrs
      versionsPanel.preview = (version) => emit('update:previewedVersion', version)
      versionsPanel.restore = (version) => emit('restoreVersion', version)
      versionsPanel.download = (version) => emit('downloadVersion', version)
      versionsPanel.back = () => emit('back')
      expose({
        reloadVersions: async () => {
          versionsPanel.reloads += 1
        },
        nameVersion: async () => {
          versionsPanel.namings += 1
        },
        tellRestoredByOther: async (restored: unknown) => {
          versionsPanel.restoredByOther.push(restored)
        },
      })
      return () => {
        versionsPanel.isOpen = props.panel === 'versions'
        versionsPanel.saveFirst = props.saveFirst
        versionsPanel.canRestore = props.canRestoreVersion
        versionsPanel.canSave = props.canSaveVersion
        versionsPanel.previewed = props.previewedVersion
        return h('aside', { 'data-side-panel': props.panel ?? '' })
      }
    },
  },
}))
vi.mock('@/apps/slides/components/NavigationPanel.vue', async () => {
  const { slides } = await import('@/apps/slides/stores/slide')
  return {
    default: defineComponent({
      emits: ['changeSlide'],
      setup:
        (_, { emit }) =>
        () =>
          h(
            'nav',
            { onClick: (event: MouseEvent) => event.stopPropagation() },
            slides.value.map((_slide, index) =>
              h('button', { onClick: () => emit('changeSlide', index) }),
            ),
          ),
    }),
  }
})
for (const path of [
  '@/apps/slides/components/SlideContainer.vue',
  '@/apps/slides/components/LayoutDialog.vue',
]) {
  vi.doMock(path, () => ({ default: { render: () => null } }))
}

vi.doMock('./ExportView.vue', () => ({
  default: {
    props: { slides: { type: Array, default: () => [] } },
    setup(props: { slides: unknown[] }) {
      return () => {
        exported.slides = props.slides
        return h('div', [h('span', { style: 'font-family: Anton' }, 'Drawn')])
      }
    },
  },
}))

vi.doMock('@/apps/slides/components/Toolbar.vue', () => ({
  default: { render: () => h('div', { 'data-toolbar': '' }) },
}))

vi.doMock('@/apps/slides/components/PropertiesPanel.vue', () => ({
  default: { render: () => h('div', { 'data-properties': '' }) },
}))

vi.doMock('@/apps/slides/components/ThemeDialog.vue', () => ({
  default: {
    props: { update: Boolean, open: Boolean },
    emits: ['create', 'update'],
    setup(props: { update: boolean; open: boolean }, { emit }: SetupContext) {
      if (props.update) {
        themeChange.update = (theme) => emit('update', theme)
      } else {
        themeChange.create = (theme) => emit('create', theme)
      }

      return () => (props.open && !props.update ? h('div', { 'data-theme-pick': '' }) : null)
    },
  },
}))

vi.doMock('@/apps/slides/components/OfflineCopyButton.vue', () => ({
  default: {
    setup(_: unknown, { expose }: SetupContext) {
      expose({ statusText: 'Keep offline', open: () => {} })
      return () => null
    },
  },
}))

vi.doMock('@/apps/slides/pages/Slideshow.vue', () => ({
  __esModule: true,
  default: { render: () => h('div', { 'data-show': '' }) },
}))

const { default: SlidesSurface } = await import('./SlidesSurface.vue')

function answer(message: unknown) {
  return new Response(JSON.stringify({ message }), { status: 200 })
}

function session(
  docname: string,
  access: Ref<{ role: number }>,
  media: DocumentSession['media'],
  panels: DocumentSession['panels']['value'],
  credentials: DocumentSession['credentials'] | undefined,
): DocumentSession {
  return fromPartial<DocumentSession>({
    nodeId: 'node-1',
    contentDoctype: 'Presentation',
    contentDocname: docname,
    title: ref('Quarterly plan'),
    folder: ref(null),
    state: ref('Active'),
    access,
    panels: ref(panels),
    refreshAccess: async () => {},
    credentials: credentials ?? {
      context: undefined,
      heldContext: undefined,
      fetch: async () => new Response(versionBytes.current),
      group: (nodeIds: readonly string[]) => [
        { context: undefined, nodeIds: [...nodeIds], fetch: server.fetch },
      ],
    },
    versions: {
      restore: async () => {},
      contentUrl: (seq: string) => `/versions/${seq}`,
    },
    canShare: ref(false),
    canStar: ref(true),
    isStarred: ref(false),
    setStarred: async () => {},
    comments: {
      list: async () => {
        driveComments.reads += 1
        return { threads: driveComments.threads }
      },
      create: async (...sent: unknown[]) => {
        driveComments.sent.push(sent)
        return { name: 'thread-new' }
      },
    },
    media,
  })
}

export async function openedSurface({
  path = '',
  role = 50,
  slides = served.slides,
  firstLoad,
  media = fromAny<DocumentSession['media'], () => undefined>(() => undefined),
  composite,
  deck,
  panels = ['comments', 'versions'],
  credentials,
  focused = false,
  follow,
}: {
  path?: string
  role?: number
  slides?: unknown[]
  firstLoad?: Promise<void | Response>
  media?: DocumentSession['media']
  composite?: Record<string, unknown[] | Error | Promise<unknown[]> | { node: string }>
  deck?: Record<string, unknown>
  panels?: DocumentSession['panels']['value']
  credentials?: DocumentSession['credentials']
  focused?: boolean
  follow?: string
} = {}) {
  const docname = `p${++fakeServer.opens}`
  const loads: Array<Promise<void | Response>> = []
  if (firstLoad) {
    loads.push(firstLoad)
  }

  server.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.includes('/preview')) {
      return new Response(JSON.stringify({ preview: null }), { status: 200 })
    }

    if (url.includes('convert_version')) {
      return answer(versionConversion.answer)
    }

    if (url.includes('get_templates')) {
      if (fakeServer.isFailingTemplates) {
        throw new TypeError('Failed to fetch')
      }

      return answer(templates.list)
    }

    if (url.includes('update_slide_attachments')) {
      const { slide } = JSON.parse(String(init?.body))
      await slideAdoption.held
      const sent = typeof slide.elements === 'string' ? JSON.parse(slide.elements) : slide.elements
      const elements = sent.map((element: { src?: string }) =>
        element.src ? { ...element, src: `adopted:${element.src}` } : element,
      )
      return answer({ ...slide, elements: JSON.stringify(elements) })
    }

    const mediaRead = url.match(/\/api\/suite\/drive\/nodes\/([^/?]+)\/media/)
    if (mediaRead) {
      const node = decodeURIComponent(mediaRead[1])
      driveMedia.reads.push({ node, links: new Headers(init?.headers).get('X-Drive-Links') })
      const media = (driveMedia.byNode.get(node) ?? []).map((row) => ({
        ...row,
        title: 'picture.png',
        mime: 'image/png',
        size: 1,
        expires: 900,
      }))
      return new Response(JSON.stringify({ data: { media } }), { status: 200 })
    }

    if (composite && url.includes('composite_manifest')) {
      const references = Object.entries(composite).map(([reference, group], index) => ({
        reference,
        index: index + 1,
        presentation: reference,
        node: sourceNode(group),
      }))

      return answer({
        presentation: docname,
        node: 'node-1',
        modified: 'M1',
        group_limit: 1,
        reference_count: references.length,
        references,
      })
    }

    if (composite && url.includes('composite_group')) {
      const [reference] = JSON.parse(String(init?.body)).references
      const group = await composite[reference]
      if (group instanceof Error) {
        throw group
      }

      return answer({
        presentation: docname,
        node: 'node-1',
        references: [
          {
            reference,
            index: 1,
            presentation: reference,
            readable: true,
            node: sourceNode(group),
            composite: false,
            slides: sourceNode(group) ? null : group,
          },
        ],
      })
    }

    const held = loads.shift()
    const heldAnswer = held && (await held)
    if (heldAnswer) {
      return heldAnswer
    }

    const { slides: _servedRows, ...shell } = structuredClone(served)
    const opening = { ...shell, name: docname, is_composite: composite ? 1 : 0, ...deck }
    return answer(deck?.is_converted ? opening : { ...opening, slides })
  })
  const follows: (string | null)[] = []
  const access = ref({ role })
  const opened = session(docname, access, media, panels, credentials)
  const view = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/d/:node',
        component: SlidesSurface,
        props: () => ({
          session: opened,
          focused,
          follow,
          'onUpdate:follow': (user: string | null) => follows.push(user),
        }),
        children: [
          { path: 'present', name: 'slides-slideshow', component: view },
          { path: ':slug?', name: 'document-host', component: view },
        ],
      },
    ],
  })
  await router.push(`/d/node-1${path}`)
  const app = createApp(defineComponent({ setup: () => () => h(RouterView) }))
  app.use(router).use(translationPlugin)
  const root = document.createElement('div')
  document.body.append(root)
  app.mount(root)
  if (!firstLoad && !composite && !deck?.is_converted && !focused) {
    await vi.waitFor(() => expect(thumbnails(root)).toHaveLength(slides.length))
  }

  return { app, root, docname, router, access, loads, session: opened, follows }
}

export function shown() {
  return document.querySelector('[data-show]') !== null
}

function sourceNode(group: unknown) {
  return group && typeof group === 'object' && 'node' in group ? String(group.node) : null
}

export function thumbnails(root: Element) {
  return [...root.querySelectorAll<HTMLButtonElement>('nav button')]
}

export function startsFromEmptyStore() {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"message":"pong"}')),
    )
  })

  afterEach(() => {
    fakeServer.isFailingTemplates = false
    versionConversion.answer = {}
    versionsPanel.isOpen = false
    templates.list = []
    slideAdoption.held = null
    served.modified = 'M1'
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
}

export {
  collabRoom,
  realtime,
  savedStates,
  commentPanel,
  server,
  signedIn,
  versionsPanel,
  exported,
  themeChange,
  forgetTemplates,
  warms,
  visits,
}
