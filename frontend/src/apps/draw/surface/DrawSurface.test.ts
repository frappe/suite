import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref, type App, type Ref } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { railHidden } from '@/platform/rail'

import type { Scene } from '../canvas/selection'
import DrawSurface from './DrawSurface.vue'
import type { DraftOffer } from './oldDrafts'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

interface Opened {
  mode: Ref<string>
  isUnreadable: Ref<boolean>
  hasTooManyShapes: Ref<boolean>
  skippedShapes: Ref<number>
  refusedReason: Ref<string | null>
  sizeLimit: Ref<'near' | 'full' | null>
  restoreShapes: ReturnType<typeof vi.fn>
  readable: Ref<boolean>
  editable: Ref<boolean>
  writable: Ref<boolean>
  isPaused: Ref<boolean>
  hasUnsent: Ref<boolean>
  room: Ref<unknown>
  open: ReturnType<typeof vi.fn>
  reopen: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  restoreVersion: ReturnType<typeof vi.fn>
}
interface Options {
  follow: () => string | null
  onUnfollow: () => void
  ownsKeyboard: () => boolean
  onVersionRestored: (restored: unknown) => void
  mayEdit: () => boolean
}
const drawing = vi.hoisted(() => ({
  opened: fromPartial<Opened | null>(null),
  options: fromPartial<Options | null>(null),
  header: fromPartial<Record<string, unknown> | null>(null),
  menu: fromPartial<Record<string, unknown> | null>(null),
  side: fromPartial<Record<string, unknown> | null>(null),
  preview: fromPartial<Record<string, unknown> | null>(null),
  shownBar: fromPartial<Record<string, unknown> | null>(null),
}))
const sideCalls = vi.hoisted(() => ({
  reloadVersions: vi.fn(),
  tellRestoredByOther: vi.fn(),
}))
const ui = vi.hoisted(() => ({
  confirm: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  fetched: vi.fn(async () => new Uint8Array([1, 2, 3])),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Button: {
      render(this: { $attrs: { label: string } }) {
        return h('button', this.$attrs.label)
      },
    },
    dialog: { confirm: ui.confirm },
    toast: { success: ui.success, error: ui.error, warning: ui.warning },
  }
})
vi.mock('@/apps/drive', () => ({
  DriveDocumentHeader: {
    inheritAttrs: false,
    render(this: { $attrs: Record<string, unknown>; $slots: { menu?: () => unknown } }) {
      drawing.header = { ...this.$attrs }
      return this.$slots.menu?.()
    },
    unmounted() {
      drawing.header = null
    },
  },
  DriveDocumentMenu: {
    inheritAttrs: false,
    render(this: { $attrs: Record<string, unknown> }) {
      drawing.menu = { ...this.$attrs }
      return null
    },
  },
  DriveDocumentSidePanel: {
    inheritAttrs: false,
    setup(_props: unknown, { expose }: { expose: (value: unknown) => void }) {
      expose(sideCalls)
    },
    render(this: { $attrs: Record<string, unknown> }) {
      drawing.side = { ...this.$attrs }
      return null
    },
  },
  DriveVersionShownBar: {
    inheritAttrs: false,
    render(this: { $attrs: Record<string, unknown> }) {
      drawing.shownBar = { ...this.$attrs }
      return null
    },
    unmounted() {
      drawing.shownBar = null
    },
  },
  fetchVersion: ui.fetched,
  useDocumentComments: () => ({}),
}))
const exporting = vi.hoisted(() => ({
  run: vi.fn(),
  save: vi.fn(),
}))
vi.mock('./exportDrawing', async (original) => ({
  ...(await original<typeof import('./exportDrawing')>()),
  exportDrawing: exporting.run,
  saveFile: exporting.save,
}))
vi.mock('./DrawVersionPreview.vue', () => ({
  default: {
    inheritAttrs: false,
    render(this: { $attrs: Record<string, unknown> }) {
      drawing.preview = { ...this.$attrs }
      return null
    },
    unmounted() {
      drawing.preview = null
    },
  },
}))
const signedIn = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return { user: ref<{ id: string } | null>({ id: 'ann@example.com' }) }
})
vi.mock('@/platform/session', async (original) => {
  const actual = await original<typeof import('@/platform/session')>()
  return { ...actual, useSession: () => ({ ...actual.useSession(), user: signedIn.user }) }
})
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
const committed = vi.hoisted(() => ({
  order: new Array<string>(),
  inert: fromPartial<unknown>(null),
  phone: fromPartial<unknown>(null),
}))
const screen = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return { isPhone: ref(false) }
})
vi.mock('./usePhone', () => ({ usePhone: () => screen.isPhone }))
vi.mock('../App.vue', () => ({
  default: {
    inheritAttrs: false,
    setup(
      _props: unknown,
      { expose, attrs }: { expose: (value: unknown) => void; attrs: Record<string, unknown> },
    ) {
      expose({ commitNow: () => committed.order.push('commit'), flush: async () => {} })
      return () => {
        committed.inert = attrs.inert
        committed.phone = attrs.phone
        return null
      }
    },
  },
}))
const drafts = vi.hoisted(() => ({ offer: vi.fn(async (_offer: DraftOffer) => null) }))
vi.mock('./oldDrafts', async (original) => ({
  ...(await original<typeof import('./oldDrafts')>()),
  offerOldDrafts: drafts.offer,
}))
vi.mock('@/platform/collab/UsersBar.vue', () => ({ default: { render: () => null } }))
vi.mock('./liveDrawing', async () => {
  const { ref } = await import('vue')
  return {
    createLiveDrawing: (_session: unknown, options: typeof drawing.options) => {
      drawing.options = options
      const opened = {
        mode: ref('live'),
        readable: ref(true),
        editable: ref(true),
        writable: ref(true),
        isPaused: ref(false),
        isUnreadable: ref(false),
        hasTooManyShapes: ref(false),
        skippedShapes: ref(0),
        refusedReason: ref<string | null>(null),
        sizeLimit: ref<'near' | 'full' | null>(null),
        restoreShapes: vi.fn(async () => {}),
        hasUnsent: ref(false),
        saveState: ref('clean'),
        collaborators: ref([]),
        room: ref({}),
        open: vi.fn(),
        reopen: vi.fn(),
        close: vi.fn(() => committed.order.push('close')),
        currentView: () => ({ x: 4, y: 5, scale: 2 }),
        currentScene: () => scene.value,
        currentSelection: () => scene.selection,
        loadPicture: async (source: string) => source,
        pictureName: async (source: string) => `${source}.png`,
        pictureUrl: (source: string) => source,
        saveFirst: vi.fn(async () => {}),
        restoreVersion: vi.fn(async () => ({ isRestored: true, message: 'Version restored' })),
      }
      drawing.opened = opened
      return opened
    },
  }
})

const scene = vi.hoisted(() => {
  const value: Scene = { rectangles: [], lines: [] }
  const selection: string[] = []
  return { value, selection }
})
const BOX = { id: 'box', x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }

let app: App | null = null
const host = document.createElement('div')

const session = fromPartial<DocumentSession>({
  panels: ref(['comments', 'versions']),
  canShare: ref(false),
  title: ref('Plan'),
  credentials: { fetch: vi.fn() },
})

function openDrawing(props: Record<string, unknown> = {}) {
  app = createApp(DrawSurface, { session, ...props })
  app.mount(host)
  return drawing.opened!
}

afterEach(() => {
  screen.isPhone.value = false
  signedIn.user.value = { id: 'ann@example.com' }
  scene.value = { rectangles: [], lines: [] }
  scene.selection = []
  app?.unmount()
  app = null
  vi.clearAllMocks()
})

const VERSION = { seq: 7, label: 'Before the move', creation: '2026-12-01 10:00:00' }

function call(attrs: Record<string, unknown> | null, name: string, ...args: unknown[]): unknown {
  const listener = attrs?.[name]
  if (typeof listener !== 'function') throw new Error(`Nothing listens to ${name}`)
  return listener(...args)
}

async function preview(version: unknown = VERSION) {
  call(drawing.side, 'onUpdate:previewedVersion', version)
  await nextTick()
}

async function confirmRestoreOf(version: unknown = VERSION) {
  call(drawing.side, 'onRestoreVersion', version)
  await call(ui.confirm.mock.lastCall?.[0], 'onConfirm')
  await nextTick()
}

it('offers Versions, and only Versions, in the drawing menu, and opens the panel from it', async () => {
  openDrawing()
  await nextTick()

  expect(drawing.menu).toMatchObject({ panels: ['versions'], panel: null })
  call(drawing.menu, 'onTogglePanel', 'versions')
  await nextTick()

  expect(drawing.side).toMatchObject({ panel: 'versions', 'can-restore-version': true })
  expect(drawing.menu).toMatchObject({ panel: 'versions' })
})

it('shows a picked version over the live drawing, which stays as it is, until going back', async () => {
  openDrawing()
  await nextTick()
  expect(drawing.options?.ownsKeyboard()).toBe(true)

  await preview()

  expect(drawing.preview).toMatchObject({ seq: 7, view: { x: 4, y: 5, scale: 2 } })
  expect(drawing.shownBar).toMatchObject({ version: VERSION, 'can-restore': true })
  expect(committed.inert).toBe(true)
  expect(drawing.options?.ownsKeyboard()).toBe(false)
  expect(drawing.opened?.restoreVersion).not.toHaveBeenCalled()

  call(drawing.shownBar, 'onBack')
  await nextTick()

  expect(drawing.preview).toBeNull()
  expect(committed.inert).toBeUndefined()
  expect(drawing.options?.ownsKeyboard()).toBe(true)
})

it('goes back to the live drawing on Esc, unless a dialog or menu is open', async () => {
  const canvas = document.body.appendChild(document.createElement('div'))
  canvas.setAttribute('role', 'listbox')
  openDrawing()
  await nextTick()
  await preview()

  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await nextTick()
  expect(drawing.preview).toMatchObject({ seq: 7 })

  dialog.remove()
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await nextTick()
  expect(drawing.preview).toBeNull()
  canvas.remove()
})

it('restores a version after asking, then goes back to the live drawing and reloads the list', async () => {
  const opened = openDrawing()
  await nextTick()
  await preview()

  await confirmRestoreOf()

  expect(ui.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Restore this version?', confirmLabel: 'Restore' }),
  )
  expect(ui.fetched).toHaveBeenCalledWith(session, 7)
  expect(opened.restoreVersion).toHaveBeenCalledWith(7, new Uint8Array([1, 2, 3]))
  expect(ui.success).toHaveBeenCalledWith('Version restored')
  expect(sideCalls.reloadVersions).toHaveBeenCalledOnce()
  expect(drawing.preview).toBeNull()
})

it('says why a restore failed, and keeps showing the version', async () => {
  const opened = openDrawing()
  await nextTick()
  await preview()
  opened.restoreVersion.mockResolvedValueOnce({
    isRestored: false,
    message: 'This version is too large to restore',
  })

  await confirmRestoreOf()

  expect(ui.error).toHaveBeenCalledWith('This version is too large to restore', {})
  expect(ui.success).not.toHaveBeenCalled()
  expect(drawing.preview).toMatchObject({ seq: 7 })
})

it('says so when the version cannot be fetched, and restores nothing', async () => {
  const opened = openDrawing()
  await nextTick()
  ui.fetched.mockRejectedValueOnce(new Error('offline'))
  vi.spyOn(console, 'error').mockImplementationOnce(() => {})

  await confirmRestoreOf()

  expect(ui.error).toHaveBeenCalledWith('Could not restore the version')
  expect(opened.restoreVersion).not.toHaveBeenCalled()
})

it('lets a reader see versions but not restore them', async () => {
  const opened = openDrawing()
  opened.editable.value = false
  await nextTick()
  await preview()

  expect(drawing.side).toMatchObject({ 'can-restore-version': false, 'can-save-version': false })
  expect(drawing.shownBar).toMatchObject({ 'can-restore': false })
})

it('tells the panel when someone else restores a version', () => {
  openDrawing()
  const restored = { by: 'ana@example.com', version: null }

  drawing.options?.onVersionRestored(restored)

  expect(sideCalls.tellRestoredByOther).toHaveBeenCalledWith(restored)
})

it('hides the rail while the drawing is open, and gives it back on leaving', () => {
  openDrawing()
  expect(railHidden.value).toBe(true)

  app?.unmount()
  app = null
  expect(railHidden.value).toBe(false)
})

it('brings the rail back when the drawing fails to open', async () => {
  const opened = openDrawing()
  expect(railHidden.value).toBe(true)

  opened.mode.value = 'failed'
  await nextTick()

  expect(railHidden.value).toBe(false)
  expect(host.textContent).toContain('Could not open this drawing.')
})

it('shows a clear error with a retry over the board, not a blank board, when the drawing fails to open', async () => {
  const opened = openDrawing()
  opened.mode.value = 'failed'
  await nextTick()

  const error = host.querySelector('[data-open-failed] [role="alert"]')
  expect(error?.textContent).toContain('Could not open this drawing.')
  expect([...host.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
    'Retry',
  ])
  expect(committed.inert).toBe(true)
})

it('shows a lock and a short line when read access goes, like the other editors', async () => {
  const opened = openDrawing()
  opened.readable.value = false
  await nextTick()

  expect(host.querySelector('.lucide-lock-keyhole')).not.toBeNull()
  expect(host.textContent).toContain('You no longer have permission to read this drawing.')
})

it('brings the rail back and hides the header when read access goes', async () => {
  const opened = openDrawing()
  expect(railHidden.value).toBe(true)
  expect(drawing.header).not.toBeNull()

  opened.readable.value = false
  await nextTick()

  expect(railHidden.value).toBe(false)
  expect(drawing.header).toBeNull()
})

it('says view only for a reader, and editing paused once the room stops', async () => {
  const opened = openDrawing()

  expect(drawing.header).toMatchObject({ 'title-label': 'Drawing title', 'view-only': false })
  opened.editable.value = false
  await nextTick()
  expect(drawing.header).toMatchObject({ 'view-only': true, 'state-badge': '' })

  opened.isPaused.value = true
  opened.hasUnsent.value = true
  await nextTick()
  expect(drawing.header).toMatchObject({ 'view-only': false, 'state-badge': 'Editing paused' })
  expect(host.textContent).toContain('Your latest changes are kept on this device.')
})

it('shows an old drawing read only while it is upgraded for live editing', async () => {
  const opened = openDrawing()
  opened.mode.value = 'converting'
  opened.editable.value = false
  await nextTick()

  expect(drawing.header).toMatchObject({ 'view-only': false })
  expect(host.textContent).toContain('being upgraded for live editing')
})

it('opens the room on mount, and on leaving writes the open text and stroke before closing it', () => {
  committed.order.length = 0
  const opened = openDrawing()
  expect(opened.open).toHaveBeenCalledOnce()

  app?.unmount()
  app = null
  expect(committed.order).toEqual(['commit', 'close'])
})

it('reopens a failed drawing in place from its Retry button when it is in a call', async () => {
  const opened = openDrawing({ focused: true })
  opened.mode.value = 'failed'
  await nextTick()

  const retry = [...host.querySelectorAll('button')].find(
    (button) => button.textContent === 'Retry',
  )
  expect(retry).toBeDefined()
  retry!.click()
  await nextTick()

  expect(opened.reopen).toHaveBeenCalledOnce()
})

it('shows only the whiteboard in a call, leaving the rail and navigation alone, and follows who it is told', async () => {
  const { onBeforeRouteLeave } = await import('vue-router')
  const unfollowed = vi.fn()
  openDrawing({ focused: true, follow: 'ana@example.com', 'onUpdate:follow': unfollowed })

  expect(drawing.header).toBeNull()
  expect(railHidden.value).toBe(false)
  expect(onBeforeRouteLeave).not.toHaveBeenCalled()
  expect(drawing.options?.follow()).toBe('ana@example.com')

  drawing.options?.onUnfollow()
  expect(unfollowed).toHaveBeenCalledWith(null)
})

type MenuOption = {
  label: string
  disabled?: boolean
  submenu?: MenuOption[]
  onClick?: () => void
}

function exportEntries(): MenuOption[] {
  const transfer: unknown = drawing.menu?.transfer
  if (!Array.isArray(transfer)) throw new Error('No transfer options')
  return transfer.filter((option) => String(option.label).startsWith('Export'))
}

async function openMenu() {
  call(drawing.menu, 'onOpen', true)
  await nextTick()
}

it('offers Export as PNG or SVG, also to readers, and only when there is something to export', async () => {
  const opened = openDrawing()
  opened.editable.value = false
  await openMenu()

  expect(exportEntries().map((option) => [option.label, option.disabled])).toEqual([
    ['Export as PNG', true],
    ['Export as SVG', true],
  ])
  expect(exportEntries()[0]!.submenu?.map((option) => option.label)).toEqual([
    'White background',
    'Transparent background',
  ])

  scene.value = { rectangles: [BOX], lines: [] }
  await openMenu()
  expect(exportEntries().every((option) => !option.disabled)).toBe(true)

  scene.selection = ['gone']
  await openMenu()
  expect(exportEntries().every((option) => option.disabled)).toBe(true)
})

it('exports the selection after finishing typing, and saves it under the drawing title', async () => {
  openDrawing()
  scene.value = { rectangles: [BOX], lines: [] }
  scene.selection = ['box']
  const file = new Blob(['png'])
  exporting.run.mockResolvedValue({ file, missing: [] })
  committed.order.length = 0
  await openMenu()

  exportEntries()[0]!.submenu![1]!.onClick!()
  await vi.waitFor(() => expect(exporting.save).toHaveBeenCalled())

  expect(committed.order).toEqual(['commit'])
  expect(exporting.run).toHaveBeenCalledWith(
    expect.objectContaining({
      scene: { rectangles: [BOX], lines: [] },
      selection: ['box'],
      format: 'png',
      transparent: true,
      fetch: session.credentials.fetch,
    }),
  )
  expect(exporting.save).toHaveBeenCalledWith(file, 'Plan.png')
  expect(ui.warning).not.toHaveBeenCalled()
})

it('still saves the file when pictures are left out, and names them', async () => {
  openDrawing()
  scene.value = { rectangles: [BOX], lines: [] }
  exporting.run.mockResolvedValue({ file: new Blob(['svg']), missing: ['beach', 'dog'] })
  await openMenu()

  exportEntries()[1]!.onClick!()
  await vi.waitFor(() => expect(ui.warning).toHaveBeenCalled())

  expect(exporting.save).toHaveBeenCalledWith(expect.any(Blob), 'Plan.svg')
  expect(ui.warning).toHaveBeenCalledWith(
    'Some pictures could not be loaded, so they were left out',
    { description: 'beach.png, dog.png' },
  )
})

it('names the pictures when none could be loaded and there is no file', async () => {
  openDrawing()
  scene.value = { rectangles: [BOX], lines: [] }
  exporting.run.mockResolvedValue({ file: null, missing: ['beach'] })
  await openMenu()

  exportEntries()[1]!.onClick!()
  await vi.waitFor(() => expect(ui.warning).toHaveBeenCalled())

  expect(exporting.save).not.toHaveBeenCalled()
  expect(ui.error).not.toHaveBeenCalled()
  expect(ui.warning).toHaveBeenCalledWith(
    'The pictures could not be loaded, so nothing was exported',
    { description: 'beach.png' },
  )
})

it('opens view only on a phone: no editing, a note that says why, and Versions, Export and Share still offered', async () => {
  screen.isPhone.value = true
  const opened = openDrawing()
  opened.editable.value = false
  await nextTick()

  expect(drawing.options?.mayEdit()).toBe(false)
  expect(committed.phone).toBe(true)
  expect(drawing.header).toMatchObject({ 'state-badge': 'View only on phone' })
  expect(drawing.menu).toMatchObject({ panels: ['versions'] })
  expect(drawing.menu?.transfer).toHaveLength(2)
  expect(drawing.side).toMatchObject({
    'can-restore-version': false,
    'can-save-version': false,
  })
})

it('keeps editing and says nothing about phones on a larger screen', async () => {
  openDrawing()
  await nextTick()

  expect(drawing.options?.mayEdit()).toBe(true)
  expect(committed.phone).toBe(false)
  expect(drawing.header).toMatchObject({ 'state-badge': '' })
})

it('says only View only on a phone to someone who could not edit anyway', async () => {
  screen.isPhone.value = true
  const opened = openDrawing()
  opened.editable.value = false
  opened.writable.value = false
  await nextTick()

  expect(drawing.header).toMatchObject({ 'state-badge': '', 'view-only': true })
})

it('tells a guest why they cannot edit and offers to sign in, and tells a signed-in person nothing', async () => {
  signedIn.user.value = null
  openDrawing()
  await nextTick()

  const notice = host.querySelector('[data-guest-notice]')
  expect(notice?.textContent).toContain("Guests can view drawings but can't edit them yet.")
  expect(notice?.querySelector('a')?.getAttribute('href')).toContain('/login?redirect-to=')

  app?.unmount()
  app = null
  signedIn.user.value = { id: 'ann@example.com' }
  openDrawing()
  await nextTick()

  expect(host.querySelector('[data-guest-notice]')).toBeNull()
})

it('shows a guest one notice at a time, a notice about what they see over the sign-in bar', async () => {
  signedIn.user.value = null
  const opened = openDrawing()
  await nextTick()

  expect(host.querySelector('[data-guest-notice]')).not.toBeNull()
  expect(host.textContent).not.toContain('so it opens read only')

  opened.mode.value = 'refused'
  await nextTick()

  expect(host.querySelector('[data-guest-notice]')).toBeNull()
  expect(host.textContent).toContain(
    'could not be upgraded for live editing, so it opens read only',
  )

  opened.mode.value = 'live'
  opened.hasTooManyShapes.value = true
  await nextTick()

  expect(host.querySelector('[data-guest-notice]')).toBeNull()
  expect(host.textContent).toContain('more than {0} shapes, the most Draw can show')

  opened.hasTooManyShapes.value = false
  opened.sizeLimit.value = 'near'
  await nextTick()

  expect(host.querySelector('[data-guest-notice]')).not.toBeNull()
  expect(host.textContent).not.toContain('Delete shapes to free space')
})

it('says why a drawing opens read only or pauses, naming size and shape limits', async () => {
  const opened = openDrawing()
  opened.mode.value = 'refused'
  opened.refusedReason.value = 'too_large'
  await nextTick()
  expect(host.textContent).toContain('larger than the {0} a drawing can hold for live editing')

  opened.mode.value = 'live'
  opened.isUnreadable.value = true
  opened.hasTooManyShapes.value = true
  await nextTick()
  expect(host.textContent).toContain('more than {0} shapes, the most Draw can show')

  opened.isUnreadable.value = false
  opened.hasTooManyShapes.value = false
  opened.sizeLimit.value = 'full'
  opened.isPaused.value = true
  await nextTick()
  expect(host.textContent).toContain(
    'reached its {0} size limit, so your last change was not saved. Reload',
  )

  opened.isPaused.value = false
  opened.sizeLimit.value = 'near'
  await nextTick()
  expect(host.textContent).toContain('is at its {0} size limit. Delete shapes')

  opened.sizeLimit.value = null
  opened.skippedShapes.value = 2
  await nextTick()
  expect(host.textContent).toContain(
    "{0} shapes in this drawing can't be shown in this version of Draw",
  )
})

describe('unsaved changes the old editor kept on this device', () => {
  const draft = {
    key: 'ana:drawing-1:a',
    scene: { rectangles: [{ ...BOX, x: 5 }], lines: [] },
    content: { rectangles: [{ ...BOX, x: 5 }], lines: [] },
    savedAt: 1,
  }

  async function asked() {
    const opened = openDrawing()
    await vi.waitFor(() => expect(drafts.offer).toHaveBeenCalledTimes(1))
    const [offer] = drafts.offer.mock.lastCall!
    const choice = offer.ask(draft)
    const dialog = ui.confirm.mock.lastCall![0]
    expect(dialog.title).toBe('Unsaved changes found')
    const actions: { label: string; onClick: () => unknown }[] = dialog.actions
    const press = (label: string) => actions.find((action) => action.label === label)!.onClick()
    return { opened, choice, press }
  }

  it('offers the drafts once the drawing can be edited, and only once', async () => {
    const opened = openDrawing()
    await vi.waitFor(() => expect(drafts.offer).toHaveBeenCalledTimes(1))
    opened.editable.value = false
    await nextTick()
    opened.editable.value = true
    await nextTick()
    expect(drafts.offer).toHaveBeenCalledTimes(1)
  })

  it('restores them into the drawing on Restore', async () => {
    const { opened, choice, press } = await asked()
    expect(opened.restoreShapes).not.toHaveBeenCalled()

    await press('Restore')

    expect(opened.restoreShapes).toHaveBeenCalledWith(draft.scene)
    expect(await choice).toBe('restored')
  })

  it('keeps the dialog open and the draft unhandled when the restore does not reach the server', async () => {
    const { opened, choice, press } = await asked()
    opened.restoreShapes.mockRejectedValueOnce(new Error('not saved'))

    await expect(press('Restore')).rejects.toThrow('not saved')

    const settled = await Promise.race([choice, Promise.resolve('pending')])
    expect(settled).toBe('pending')
  })

  it('saves them as a file on Download, changing nothing', async () => {
    const { opened, choice, press } = await asked()

    await press('Download')

    expect(exporting.save).toHaveBeenCalledWith(expect.any(Blob), 'Plan (unsaved changes).json')
    expect(opened.restoreShapes).not.toHaveBeenCalled()
    expect(await choice).toBe('downloaded')
  })

  it('keeps them on Later', async () => {
    const { opened, choice, press } = await asked()

    await press('Later')

    expect(await choice).toBe('later')
    expect(opened.restoreShapes).not.toHaveBeenCalled()
  })

  it('offers only Download for a draft that only removes shapes', async () => {
    scene.value = { rectangles: [BOX, { ...BOX, id: 'later' }], lines: [] }
    openDrawing()
    await vi.waitFor(() => expect(drafts.offer).toHaveBeenCalledTimes(1))
    const [offer] = drafts.offer.mock.lastCall!
    void offer.ask({ ...draft, scene: { rectangles: [BOX], lines: [] } })

    const dialog = ui.confirm.mock.lastCall![0]
    const actions: { label: string }[] = dialog.actions
    expect(actions.map((action) => action.label)).toEqual(['Download', 'Later'])
    expect(dialog.message).toContain('They only remove shapes')
  })
})
