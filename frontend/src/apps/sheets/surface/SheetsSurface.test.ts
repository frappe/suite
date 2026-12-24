import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, nextTick, onUnmounted, ref, watch } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { shellPhoneNavHidden } from '@/platform/phone-chrome'
import { railHidden } from '@/platform/rail'
import { shellShortcutsOpen } from '@/platform/shortcuts'

import { readRecovery } from './recovery'
import SheetsSurface from './SheetsSurface.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const toast = vi.hoisted(() => ({
  error: vi.fn(),
  warning: vi.fn((_message: string, _options?: { action?: { label: string } }) => 'offer-1'),
  info: vi.fn(),
  success: vi.fn(),
  dismiss: vi.fn(),
}))
vi.mock('frappe-ui', () => ({ toast }))
const drafted = vi.hoisted((): string[] => [])
type FileItem = { label: string; onClick?: () => void }
type FileActions = Record<'copy' | 'document' | 'remove', FileItem[]>
const shown = vi.hoisted(() => ({
  menu: fromPartial<Record<string, unknown>>({}),
  file: fromPartial<FileActions | null>(null),
  focusTitle: vi.fn(),
  copy: vi.fn(),
  trash: vi.fn(),
  star: vi.fn(),
  phoneMenu: [{ label: 'Download' }, { label: 'Print' }, { label: 'Find' }],
}))
vi.mock('@/apps/drive', async () => {
  const { computed } = await import('vue')
  return {
    useDocumentComments: () => ({ drafts: { start: (anchor: string) => drafted.push(anchor) } }),
    useDriveDocumentActions: () =>
      computed(() => ({
        file: [{ label: 'Make a copy', onClick: shown.copy }],
        remove: [{ label: 'Move to trash', onClick: shown.trash }],
      })),
    starAction: () => [{ label: 'Star', onClick: shown.star }],
    DriveDocumentHeader: defineComponent({
      props: { panels: { type: Array, default: () => [] } },
      setup: (props, { slots, expose }) => {
        expose({ focusTitle: shown.focusTitle })
        return () =>
          h('header', [
            h('output', { 'data-panels': '' }, props.panels.join()),
            slots.status?.(),
            slots.menu?.(),
          ])
      },
    }),
    DriveDocumentMenu: defineComponent({
      props: {
        panels: { type: Array, default: () => [] },
        settings: { type: Array<FileItem>, default: () => [] },
      },
      emits: ['togglePanel'],
      setup: (props, { emit, attrs }) => {
        return () => {
          shown.menu = attrs
          return [
            ...props.panels.map((name) =>
              h('button', { 'data-toggle': name, onClick: () => emit('togglePanel', name) }),
            ),
            ...props.settings.map(({ label, onClick }) => h('button', { onClick }, label)),
          ]
        }
      },
    }),
  }
})
vi.mock('./SheetSidePanel.vue', () => ({
  default: defineComponent({
    props: { panel: { type: String, default: null } },
    setup: (props) => () =>
      props.panel === 'comments' ? h('aside', { 'data-comments': '' }) : null,
  }),
}))
vi.mock('./navigation', () => ({ useDocumentLeaveGuard: vi.fn() }))
const router = vi.hoisted(() => ({ push: vi.fn() }))
vi.mock('vue-router', () => ({ useRouter: () => router }))

type Draft = { sheet: string; cell: string; value: string }

const editor = await vi.hoisted(async () => {
  const { reactive } = await import('vue')
  return reactive({
    saveState: fromPartial<'clean' | 'saving' | 'unsaved' | 'failed'>('clean'),
    unsent: false,
    draft: fromPartial<Draft | null>(null),
    hasLoadError: false,
    loseAccess: vi.fn(),
  })
})
vi.mock('@/apps/sheets/components/SheetEditor/index.vue', () => ({
  default: defineComponent({
    props: {
      writable: Boolean,
      openComments: { type: Function, default: null },
      fileActions: { type: Object, default: null },
    },
    emits: ['close'],
    setup(props, { emit, expose, slots }) {
      watch(
        () => props.fileActions,
        (file) => {
          shown.file = fromPartial<FileActions | null>(file)
        },
        { immediate: true },
      )
      watch(
        () => props.writable,
        (writable) => {
          if (!writable) editor.draft = null
        },
      )
      let stopped = false
      onUnmounted(() => (stopped = true))
      expose({
        activeCell: 'A1',
        currentSheet: 'Sheet1',
        sheetNames: ['Sheet1'],
        isCollab: true,
        get saveState() {
          return editor.saveState
        },
        get hasLoadError() {
          return editor.hasLoadError
        },
        keepsUnsentWork: true,
        loseAccess: async (lost: string) => {
          editor.loseAccess(lost)
          editor.draft = null
        },
        regainAccess: async () => {},
        workbookJson: async () => {
          const draft = editor.draft
          await new Promise((resolve) => setTimeout(resolve, 0))
          if (stopped) throw new Error('worker terminated')
          const snapshot = { engine: '' }
          return JSON.stringify(draft ? { ...snapshot, draft } : snapshot)
        },
        hasDraft: () => editor.draft !== null,
        hasUnsentWork: () => editor.unsent,
        flushSave: async () => {},
        goToCell: () => true,
        closeNotes: () => {},
      })
      function menus() {
        if (!props.openComments) {
          return null
        }

        return h('button', { 'data-comment-menu': '', onClick: props.openComments })
      }
      return () => [
        slots.header?.({ phoneMenu: shown.phoneMenu }),
        h('output', { 'data-writable': '' }, String(props.writable)),
        h('button', { 'data-back-home': '', onClick: () => emit('close') }),
        menus(),
        slots.banner?.(),
        slots.aside?.(),
      ]
    },
  }),
}))

const state = ref<DocumentSession['state']['value']>('Active')
const role = ref(40)
const panels = ref<DocumentSession['panels']['value']>(['comments', 'versions'])
const session = fromPartial<DocumentSession>({
  nodeId: 'node-1',
  contentDocname: 'sheet-1',
  title: ref('Budget'),
  state,
  access: computed(() => ({ role: role.value })),
  panels,
  credentials: { context: {}, fetch: vi.fn() },
  versions: {},
})

let unmount: (() => void) | undefined
beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  drafted.length = 0
  shown.menu = {}
  shown.file = null
  state.value = 'Active'
  role.value = 40
  panels.value = ['comments', 'versions']
  Object.assign(editor, { saveState: 'clean', unsent: false, draft: null, hasLoadError: false })
})
afterEach(() => unmount?.())

async function mountSurface(focused = false) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(SheetsSurface, { session, focused })
  app.mount(root)
  unmount = () => {
    app.unmount()
    root.remove()
  }
  await nextTick()
}

const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

const toggles = () =>
  [...document.querySelectorAll('[data-toggle]')].map((el) => el.getAttribute('data-toggle'))
const fileLabels = (group: keyof FileActions) =>
  (shown.file?.[group] ?? []).map((item) => item.label)
const fileItem = (group: keyof FileActions, label: string) =>
  shown.file![group].find((item) => item.label === label)!

const downloadOffer = () =>
  toast.warning.mock.calls.find(([, options]) => options?.action?.label === 'Download')

it('hides the rail while the spreadsheet is open', async () => {
  await mountSurface()

  expect(railHidden.value).toBe(true)

  unmount?.()
  unmount = undefined

  expect(railHidden.value).toBe(false)
})

it('in a call, keeps the rail and shows no Drive header or Drive file actions', async () => {
  await mountSurface(true)

  expect(railHidden.value).toBe(false)
  expect(document.querySelector('header')).toBeNull()
  expect(fileLabels('document')).toEqual([])
  expect(fileLabels('remove')).toEqual([])
})

it('keeps the rail and the phone nav on the load-error page', async () => {
  await mountSurface()

  editor.hasLoadError = true
  await nextTick()

  expect({ rail: railHidden.value, phoneNav: shellPhoneNavHidden.value }).toEqual({
    rail: false,
    phoneNav: false,
  })
})

it('goes home from the load-error page', async () => {
  await mountSurface()
  editor.hasLoadError = true
  await nextTick()

  document.querySelector<HTMLButtonElement>('[data-back-home]')!.click()

  expect(router.push).toHaveBeenCalledWith({ name: 'home' })
})

it('keeps the rail and the phone nav on the no-permission page', async () => {
  await mountSurface()

  role.value = 0
  await settle()

  expect({ rail: railHidden.value, phoneNav: shellPhoneNavHidden.value }).toEqual({
    rail: false,
    phoneNav: false,
  })
})

it('offers a signed-out reader of a public spreadsheet no comments or versions', async () => {
  const offered = () => ({
    toggles: toggles(),
    hasCommentMenu: document.querySelector('[data-comment-menu]') !== null,
    hasVersionHistory: fileLabels('document').includes('Version history'),
  })
  panels.value = []
  await mountSurface()
  expect(offered()).toEqual({ toggles: [], hasCommentMenu: false, hasVersionHistory: false })

  panels.value = ['comments', 'versions']
  await nextTick()
  expect(offered()).toEqual({
    toggles: ['comments'],
    hasCommentMenu: true,
    hasVersionHistory: true,
  })
})

it('keeps Comments out of the header row, in the ⋯ menu', async () => {
  await mountSurface()

  expect(document.querySelector('[data-panels]')?.textContent).toBe('')

  const comments = document.querySelector<HTMLElement>('[data-toggle="comments"]')!
  comments.click()
  await nextTick()
  expect(document.querySelector('[data-comments]')).not.toBeNull()

  comments.click()
  await nextTick()
  expect(document.querySelector('[data-comments]')).toBeNull()
})

it('leaves the ⋯ menu only Comments, Copy link and shortcuts, and moves the file actions to File', async () => {
  await mountSurface()

  expect(shown.menu.file).toEqual([])
  expect(shown.menu.remove).toEqual([])
  for (const prop of ['transfer', 'review', 'link']) expect(shown.menu[prop]).toBeUndefined()
  expect(toggles()).toEqual(['comments'])

  expect(fileLabels('copy')).toEqual(['Make a copy'])
  expect(fileLabels('document')).toEqual(['Rename', 'Star', 'Version history'])
  expect(fileLabels('remove')).toEqual(['Move to trash'])
})

it('opens the keyboard shortcuts from the ⋯ menu', async () => {
  await mountSurface()

  const option = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === 'Keyboard shortcuts',
  )
  option?.click()

  expect(shellShortcutsOpen.value).toBe(true)
  shellShortcutsOpen.value = false
})

it("runs File's Drive actions as the ⋯ menu ran them", async () => {
  await mountSurface()

  fileItem('copy', 'Make a copy').onClick!()
  fileItem('document', 'Star').onClick!()
  fileItem('remove', 'Move to trash').onClick!()
  fileItem('document', 'Rename').onClick!()
  expect(shown.copy).toHaveBeenCalledOnce()
  expect(shown.star).toHaveBeenCalledOnce()
  expect(shown.trash).toHaveBeenCalledOnce()
  expect(shown.focusTitle).toHaveBeenCalledOnce()
})

it('offers Rename only to people who may edit the spreadsheet', async () => {
  role.value = 20
  await mountSurface()
  expect(fileLabels('document')).toEqual(['Star', 'Version history'])

  role.value = 40
  await nextTick()
  expect(fileLabels('document')).toEqual(['Rename', 'Star', 'Version history'])
})

it('leaves the spreadsheet menus to the editor, out of the shared header', async () => {
  await mountSurface()

  expect(document.querySelector('[data-comment-menu]')).not.toBeNull()
  expect(document.querySelector('header [data-comment-menu]')).toBeNull()
})

it("starts a comment on the cursor cell from the editor's Comment, for a commenter only", async () => {
  role.value = 20
  await mountSurface()
  document.querySelector<HTMLElement>('[data-comment-menu]')!.click()
  await nextTick()
  expect(drafted).toEqual(['sheets:cell:A1!Sheet1'])
  expect(document.querySelector('[data-comments]')).not.toBeNull()

  unmount?.()
  role.value = 10
  await mountSurface()
  document.querySelector<HTMLElement>('[data-comment-menu]')!.click()
  await nextTick()
  expect(drafted).toEqual(['sheets:cell:A1!Sheet1'])
  expect(document.querySelector('[data-comments]')).not.toBeNull()
})

function screenIs(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
}

describe('SheetsSurface on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  const writable = () => document.querySelector('[data-writable]')?.textContent
  const notice = () => document.querySelector('[data-phone-notice]')?.textContent?.trim() ?? null

  it('opens a sheet the person may edit as view only, with a quiet line that editing is on desktop', async () => {
    screenIs(true)
    await mountSurface()

    expect({ writable: writable(), notice: notice() }).toEqual({
      writable: 'false',
      notice: 'Editing is available on desktop',
    })
  })

  it('keeps the sheet editable and shows no notice off a phone', async () => {
    screenIs(false)
    await mountSurface()

    expect({ writable: writable(), notice: notice() }).toEqual({ writable: 'true', notice: null })
  })

  it("hides the shell's phone nav off a phone and keeps it on a phone", async () => {
    screenIs(false)
    await mountSurface()
    const offPhone = shellPhoneNavHidden.value
    unmount?.()

    screenIs(true)
    await mountSurface()

    expect({ offPhone, onPhone: shellPhoneNavHidden.value }).toEqual({
      offPhone: true,
      onPhone: false,
    })
  })

  it("adds the editor's Download, Print and Find, then Version history, to the ⋯ menu", async () => {
    screenIs(true)
    await mountSurface()

    const added: unknown = shown.menu.discard
    if (!Array.isArray(added)) throw new Error('the ⋯ menu got no phone items')
    expect(added.map((item: FileItem) => item.label)).toEqual([
      'Download',
      'Print',
      'Find',
      'Version history',
    ])
    expect(added.slice(0, 3)).toEqual(shown.phoneMenu)
    added.slice(0, 3).forEach((item, i) => expect(item).toBe(shown.phoneMenu[i]))
    expect(added[3]).toBe(fileItem('document', 'Version history'))
  })

  it('adds only Version history, the File menu item itself, to the ⋯ menu off a phone', async () => {
    screenIs(false)
    await mountSurface()

    const added: unknown = shown.menu.discard
    if (!Array.isArray(added)) throw new Error('the ⋯ menu got no Version history')
    expect(added.map((item: FileItem) => item.label)).toEqual(['Version history'])
    expect(added[0]).toBe(fileItem('document', 'Version history'))
  })

  it('tells a viewer nothing about desktop, whose sheet stays view only there too', async () => {
    screenIs(true)
    role.value = 10
    await mountSurface()

    expect({ writable: writable(), notice: notice() }).toEqual({ writable: 'false', notice: null })
  })
})

describe('SheetsSurface losing edit access in the live room', () => {
  it('offers edits that did not reach the server as a download, though the room keeps them too', async () => {
    await mountSurface()
    Object.assign(editor, { saveState: 'unsaved', unsent: true })

    role.value = 20
    await settle()

    expect(downloadOffer()).toBeDefined()
    expect(readRecovery('node-1')).not.toBeNull()
    expect(editor.loseAccess).toHaveBeenCalledWith('lost_edit')
  })

  it('keeps the text still being typed in a cell when the sheet is trashed', async () => {
    await mountSurface()
    editor.draft = { sheet: 'Sheet1', cell: 'A2', value: '5150' }

    state.value = 'Trashed'
    await settle()

    expect(downloadOffer()).toBeDefined()
    const copy = JSON.parse(readRecovery('node-1')!.workbook)
    expect(copy.draft).toEqual({ sheet: 'Sheet1', cell: 'A2', value: '5150' })
  })

  it('offers nothing when every edit reached the server', async () => {
    await mountSurface()

    role.value = 20
    await settle()

    expect(downloadOffer()).toBeUndefined()
    expect(readRecovery('node-1')).toBeNull()
    expect(editor.loseAccess).toHaveBeenCalledWith('lost_edit')
  })

  it('leaves the copy to the tab that holds the unsent edits, not another tab of the sheet', async () => {
    await mountSurface()
    editor.saveState = 'unsaved'

    role.value = 20
    await settle()

    expect(downloadOffer()).toBeUndefined()
    expect(readRecovery('node-1')).toBeNull()
  })

  it('keeps the copy when read access goes too, though the editor then closes', async () => {
    await mountSurface()
    Object.assign(editor, { saveState: 'unsaved', unsent: true })

    role.value = 0
    await settle()

    expect(readRecovery('node-1')).not.toBeNull()
    expect(downloadOffer()).toBeDefined()
    expect(editor.loseAccess).toHaveBeenCalledWith('lost_read')
    expect(document.body.textContent).toContain('You no longer have permission to read')
  })

  it('closes the offer once edit access is back and the edits are saved', async () => {
    await mountSurface()
    Object.assign(editor, { saveState: 'unsaved', unsent: true })
    role.value = 20
    await settle()

    role.value = 40
    editor.saveState = 'saving'
    await settle()
    editor.saveState = 'clean'
    await settle()

    expect(readRecovery('node-1')).toBeNull()
    expect(toast.dismiss).toHaveBeenCalledWith('offer-1')
  })

  it('replaces the offer when edit access goes again before the edits save', async () => {
    await mountSurface()
    Object.assign(editor, { saveState: 'unsaved', unsent: true })
    role.value = 20
    await settle()
    role.value = 40
    await settle()

    role.value = 20
    await settle()

    expect(toast.warning).toHaveBeenCalledTimes(2)
    expect(toast.dismiss).toHaveBeenCalledWith('offer-1')
  })
})
