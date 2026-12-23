import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

const collab = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return {
    banner: ref<{ text: string; canReload: boolean } | null>(null),
    users: ref<Array<Record<string, unknown>>>([]),
    shareFollowing: vi.fn(),
    open: vi.fn(async () => {
      throw new Error('offline')
    }),
  }
})

const empty = await vi.hoisted(async () => {
  const { defineComponent } = await import('vue')
  return (name: string) => defineComponent({ name, setup: () => () => null })
})

const sheetTabs = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  let currentSheetSetter = (_value: string) => {}
  return {
    names: ref(['Sheet1', 'Budget']),
    setCurrentSheet: (value: string) => currentSheetSetter(value),
    bindCurrentSheet: (setter: (value: string) => void) => {
      currentSheetSetter = setter
    },
    switchSheet: vi.fn(),
    addSheet: vi.fn(),
    synced: 0,
  }
})

vi.mock('./useSheetTabs.js', async () => {
  const { ref } = await import('vue')
  return {
    useSheetTabs: ({ currentSheet }: { currentSheet: { value: string } }) => {
      const sheetNames = ref([...sheetTabs.names.value])
      sheetTabs.bindCurrentSheet((value) => {
        currentSheet.value = value
      })
      return {
        sheetNames,
        switchSheet: (name: string) => {
          sheetTabs.switchSheet(name)
          currentSheet.value = name
        },
        addSheet: sheetTabs.addSheet,
        renameSheet: vi.fn(),
        duplicateSheet: vi.fn(),
        deleteSheet: vi.fn(),
        reorderSheets: vi.fn(),
        syncNames: () => {
          sheetTabs.synced += 1
        },
        viewSnapshot: () => ({}),
        viewRestore: vi.fn(),
      }
    },
  }
})

vi.mock('frappe-ui', async () => {
  const { defineComponent, h, ref } = await import('vue')
  const Stub = defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { attrs, slots }) =>
      () =>
        h('div', attrs, slots.default?.()),
  })
  const Null = defineComponent({ setup: () => () => null })
  const Button = defineComponent({
    inheritAttrs: false,
    props: { label: String },
    emits: ['click'],
    setup(props, { attrs, emit, slots }) {
      return () =>
        h(
          'button',
          { ...attrs, type: 'button', onClick: () => emit('click') },
          slots.default?.() ?? props.label,
        )
    },
  })
  const exports = {
    Badge: Stub,
    Button,
    Dialog: Null,
    Dropdown: Stub,
    FormControl: Stub,
    Spinner: Stub,
    Tooltip: Stub,
    toast: {
      error: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
      success: vi.fn(),
      dismiss: vi.fn(),
    },
    dialog: { confirm: vi.fn(), prompt: vi.fn() },
    useKeyboardShortcut: () => {},
    usePortalTarget: () => ref(null),
  }
  return exports
})
vi.mock('@/api', () => ({
  api: new Proxy({}, { get: () => new Proxy({}, { get: () => ({}) }) }),
  client: { query: vi.fn(async () => ({})), mutation: vi.fn(async () => ({})) },
}))
vi.mock('@/platform/shortcuts', async () => {
  const { defineComponent } = await import('vue')
  return {
    ShortcutsDialog: defineComponent({ setup: () => () => null }),
    isMacPlatform: () => false,
    useInteractionWithin: () => ref(true),
    openAreaShortcuts: vi.fn(),
    provideAreaShortcuts: vi.fn(),
  }
})
vi.mock('../../canvas/index', () => ({
  createGrid: () =>
    new Proxy(
      {},
      {
        get: (_target, prop) => {
          if (prop === 'getSelection') return () => ({ r0: 0, c0: 0, r1: 0, c1: 0 })
          if (prop === 'getActiveCell') return () => 'A1'
          return () => undefined
        },
      },
    ),
}))
vi.mock('./useWorkbook.js', () => ({
  useWorkbook: () =>
    new Proxy(
      {},
      {
        get: () => () => Promise.resolve(),
      },
    ),
}))
const loadBody = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./usePersistence.js', async () => {
  const { ref } = await import('vue')
  return {
    usePersistence: () => ({
      loadError: ref(null),
      legacyCurrent: ref(null),
      importedFrom: ref(null),
      loadSheet: vi.fn(async () => null),
      loadBody,
      workbookJson: vi.fn(async () => '{}'),
    }),
  }
})
const exporter = vi.hoisted(() => ({
  exportCSV: vi.fn(async () => {}),
  exportXLSX: vi.fn(async () => {}),
  print: vi.fn(async () => {}),
  importCSV: vi.fn(),
  importXLSX: vi.fn(),
}))
vi.mock('./useExportImport.js', () => ({ useExportImport: () => exporter }))

vi.mock('./useCollabRoom', async () => {
  const { computed, ref } = await import('vue')
  return {
    useCollabRoom: () => ({
      open: collab.open,
      isLive: ref(false),
      preparing: ref(false),
      isDayFirst: ref(false),
      setDayFirst: vi.fn(),
      showFailedImport: vi.fn(),
      dispatch: vi.fn(),
      server: () => null,
      commit: vi.fn(async () => {}),
      showPivot: vi.fn(),
      undo: vi.fn(async () => null),
      redo: vi.fn(async () => null),
      canUndo: ref(false),
      canRedo: ref(false),
      status: ref(null),
      saveState: ref(null),
      hasUnsent: () => false,
      editingState: ref('editing'),
      canArrange: ref(true),
      banner: collab.banner,
      users: collab.users,
      cursors: computed(() => new Map()),
      shareSelection: vi.fn(),
      shareTyping: vi.fn(),
      followers: computed(() => 0),
      shareView: vi.fn(),
      shareFollowing: collab.shareFollowing,
      followSelection: () => null,
      restore: vi.fn(),
      typedInputs: vi.fn(),
      docState: vi.fn(async () => null),
      flush: vi.fn(async () => {}),
      loseAccess: vi.fn(async () => {}),
      regainAccess: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
    }),
  }
})
interface TabsBarSeen {
  click: (name: string, e: MouseEvent) => void
  peerClick: (user: string) => void
  addSheet: () => void
  readOnly: boolean | null
}
interface ToolbarSeen {
  readOnly: boolean | null
}
interface HeaderSeen {
  viewOnly: boolean | null
}
const tabsBar = vi.hoisted((): TabsBarSeen => ({
  click: () => {},
  peerClick: () => {},
  addSheet: () => {},
  readOnly: null,
}))

const toolbar = vi.hoisted((): ToolbarSeen => ({ readOnly: null }))
const header = vi.hoisted((): HeaderSeen => ({ viewOnly: null }))

const phone = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return ref(false)
})
vi.mock('./usePhone', () => ({ usePhone: () => phone }))

vi.mock('./AISettingsDialog.vue', () => ({ default: empty('AISettingsDialog') }))
vi.mock('./AskBar.vue', () => ({ default: empty('AskBar') }))
vi.mock('./ChartDialog.vue', () => ({ default: empty('ChartDialog') }))
vi.mock('./ChartOverlay.vue', () => ({ default: empty('ChartOverlay') }))
vi.mock('./ConditionalFormatDialog.vue', () => ({ default: empty('ConditionalFormatDialog') }))
vi.mock('./FilterPanel.vue', () => ({ default: empty('FilterPanel') }))
vi.mock('./FindReplace.vue', () => ({ default: empty('FindReplace') }))
vi.mock('./HyperlinkDialog.vue', () => ({ default: empty('HyperlinkDialog') }))
vi.mock('./LinkPreviewCard.vue', () => ({ default: empty('LinkPreviewCard') }))
vi.mock('./NamedRangesDialog.vue', () => ({ default: empty('NamedRangesDialog') }))
vi.mock('./NotesPanel.vue', () => ({ default: empty('NotesPanel') }))
vi.mock('./PivotDialog.vue', () => ({ default: empty('PivotDialog') }))
vi.mock('./SheetContextMenu.vue', () => ({ default: empty('SheetContextMenu') }))
vi.mock('./SheetImportBanner.vue', () => ({ default: empty('SheetImportBanner') }))
vi.mock('./SheetMenuBar.vue', () => ({ default: empty('SheetMenuBar') }))
vi.mock('./SheetTabMenu.vue', () => ({ default: empty('SheetTabMenu') }))
vi.mock('./SheetTabsBar.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      name: 'SheetTabsBar',
      props: { readOnly: Boolean },
      emits: ['tab-click', 'add-sheet', 'peer-click'],
      setup(props, { emit }) {
        tabsBar.click = (name, e) => emit('tab-click', name, e)
        tabsBar.addSheet = () => emit('add-sheet')
        tabsBar.peerClick = (user) => emit('peer-click', user)
        return () => {
          tabsBar.readOnly = props.readOnly
          return null
        }
      },
    }),
  }
})
vi.mock('./SheetToolbar.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      name: 'SheetToolbar',
      props: { readOnly: Boolean },
      setup(props) {
        return () => {
          toolbar.readOnly = props.readOnly
          return null
        }
      },
    }),
  }
})
vi.mock('./SlicerPanel.vue', () => ({ default: empty('SlicerPanel') }))
vi.mock('./SortDialog.vue', () => ({ default: empty('SortDialog') }))
vi.mock('./SplitTextPopover.vue', () => ({ default: empty('SplitTextPopover') }))
vi.mock('./ValidationDialog.vue', () => ({ default: empty('ValidationDialog') }))
vi.mock('@/platform/collab/UsersBar.vue', () => ({ default: empty('UsersBar') }))

const { default: SheetEditor } = await import('./index.vue')

let app: App | null = null
let host: HTMLElement | null = null

afterEach(() => {
  app?.unmount()
  app = null
  host?.remove()
  host = null
  collab.banner.value = null
  collab.users.value = []
  collab.shareFollowing.mockClear()
  localStorage.clear()
  sheetTabs.names.value = ['Sheet1', 'Budget']
  sheetTabs.switchSheet.mockClear()
  sheetTabs.addSheet.mockClear()
  sheetTabs.synced = 0
  phone.value = false
  collab.open.mockClear()
  collab.open.mockImplementation(async () => {
    throw new Error('offline')
  })
  vi.restoreAllMocks()
})

async function mountEditor(
  focused: boolean,
  followUser: string | null = null,
  withCollab = true,
  writable = true,
  asked = ref(followUser),
) {
  const reopened = vi.fn()
  const closed = vi.fn()
  const unfollowed = vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({
    setup: () => () =>
      h(
        SheetEditor,
        {
          id: 'sheet-1',
          collabSession: withCollab ? { nodeId: 'node-1' } : null,
          focused,
          followUser: asked.value,
          writable,
          onReopen: reopened,
          onClose: closed,
          onUnfollow: unfollowed,
        },
        {
          header: ({ viewOnly }: { viewOnly: boolean }) => {
            header.viewOnly = viewOnly
            return null
          },
        },
      ),
  })
  app.use(createPinia())
  app.mount(host)
  await nextTick()
  return { root: host, reopened, closed, unfollowed }
}

function button(root: HTMLElement, label: string) {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === label,
  )
}

describe('the sheet error and paused banners', () => {
  it('reopens the sheet in place from Reload in a call and offers no way back home', async () => {
    const { root, reopened } = await mountEditor(true)
    await vi.waitFor(() => expect(root.textContent).toContain("Couldn't open this sheet"))
    button(root, 'Reload')!.click()

    expect(reopened).toHaveBeenCalledOnce()
    expect(button(root, 'Back to home')).toBeUndefined()
  })

  it('reopens in place from the paused banner in a call', async () => {
    collab.open.mockImplementation(() => new Promise(() => {}))
    collab.banner.value = { text: 'Paused', canReload: true }
    const { root, reopened } = await mountEditor(true)
    await vi.waitFor(() => expect(root.textContent).toContain('Paused'))
    button(root, 'Reload')!.click()

    expect(reopened).toHaveBeenCalledOnce()
  })

  it('keeps Back to home outside a call', async () => {
    const { root, reopened, closed } = await mountEditor(false)
    await vi.waitFor(() => expect(root.textContent).toContain("Couldn't open this sheet"))

    button(root, 'Back to home')!.click()

    expect(reopened).not.toHaveBeenCalled()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('says a sheet the convert gave up on could not be moved, and offers its Excel file', async () => {
    collab.open.mockImplementation(async () => 'unmoved')
    const { root } = await mountEditor(false)
    await vi.waitFor(() =>
      expect(root.textContent).toContain("This sheet couldn't be moved to the new version"),
    )
    expect(button(root, 'Download .xlsx')).toBeDefined()
    expect(button(root, 'Back to home')).toBeDefined()
  })

  it('says a sheet still on the old sync is being moved, and opens nothing in its place', async () => {
    collab.open.mockImplementation(async () => 'old')
    const { root } = await mountEditor(false)
    await vi.waitFor(() =>
      expect(root.textContent).toContain('This sheet is still being moved to the new version'),
    )
    expect(root.textContent).toContain('This can take up to an hour. Reload to try again.')
    expect(button(root, 'Reload')).toBeDefined()
    expect(button(root, 'Download .xlsx')).toBeUndefined()
    expect(button(root, 'Back to home')).toBeDefined()
  })
})

describe('a version from before the move to the new sync', () => {
  it('says to make a copy in place of the grid, and keeps the version bar', async () => {
    host = document.createElement('div')
    document.body.append(host)
    const version = new TextEncoder().encode('{"schema":"sheets-document/2","codec":"yjs1"}')
    app = createApp({
      setup: () => () =>
        h(SheetEditor, { id: 'sheet-1', version }, { banner: () => h('div', { 'data-bar': '' }) }),
    })
    app.use(createPinia())
    app.mount(host)
    const root = host

    await vi.waitFor(() =>
      expect(root.querySelector('.sn-version-notice')?.textContent).toContain(
        'This version is from before Sheets moved to its new format. Make a copy to see it.',
      ),
    )
    expect(root.querySelector('[data-bar]')).not.toBeNull()
    expect(root.querySelector('.sn-load-error')).toBeNull()
  })

  it('refuses to download it, and says to make a copy', async () => {
    host = document.createElement('div')
    document.body.append(host)
    const version = new TextEncoder().encode('{"schema":"sheets-document/2","codec":"yjs1"}')
    const editor = ref<{ exportXLSX(): Promise<void>; whenLoaded(): Promise<void> } | null>(null)
    app = createApp({
      setup: () => () => h(SheetEditor, { id: 'sheet-1', version, ref: editor }),
    })
    app.use(createPinia())
    app.mount(host)
    const root = host
    await vi.waitFor(() => expect(root.querySelector('.sn-version-notice')).not.toBeNull())
    const { toast } = await import('frappe-ui')

    await editor.value?.exportXLSX()

    expect(exporter.exportXLSX).not.toHaveBeenCalled()
    expect(toast.warning).toHaveBeenCalledWith(
      'This version is from before Sheets moved to its new format. Make a copy to see it.',
    )
  })
})

describe('a version from before editing together', () => {
  it('shows its cells, with no notice', async () => {
    host = document.createElement('div')
    document.body.append(host)
    const body = { sheet: { cells: { A1: 'Tea' } } }
    const version = new TextEncoder().encode(
      JSON.stringify({ schema: 'sheet/1', sheets_data: JSON.stringify(body), head_seq: 3 }),
    )
    app = createApp({ setup: () => () => h(SheetEditor, { id: 'sheet-1', version }) })
    app.use(createPinia())
    app.mount(host)

    await vi.waitFor(() => expect(loadBody).toHaveBeenCalledWith(body, { inDrive: true }))
    expect(host.querySelector('.sn-version-notice')).toBeNull()
    expect(host.querySelector('.sn-load-error')).toBeNull()
  })
})

describe('restoring the last tab', () => {
  const key = 'sheets:last-tab:sheet-1'

  it.each([
    { focused: false, followUser: null, restores: true },
    { focused: false, followUser: 'ana@example.com', restores: false },
    { focused: true, followUser: null, restores: false },
  ])(
    'restores the last tab only outside a call or following',
    async ({ focused, followUser, restores }) => {
      localStorage.setItem(key, 'Budget')
      await mountEditor(focused, followUser, false)
      await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
      if (restores) expect(sheetTabs.switchSheet).toHaveBeenCalledWith('Budget')
      else expect(sheetTabs.switchSheet).not.toHaveBeenCalled()
    },
  )

  it.each([
    { focused: true, followUser: null },
    { focused: false, followUser: 'ana@example.com' },
  ])(
    'keeps the personal last tab when the tab changes in a call or following',
    async ({ focused, followUser }) => {
      localStorage.setItem(key, 'Sheet1')
      await mountEditor(focused, followUser, false)
      await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
      sheetTabs.setCurrentSheet('Budget')
      await nextTick()
      await nextTick()
      expect(localStorage.getItem(key)).toBe('Sheet1')
    },
  )
})

describe('focus after a tab click', () => {
  it.each([
    { onPhone: false, focuses: true },
    { onPhone: true, focuses: false },
  ])(
    'focuses the grid after a tab click: on a phone $onPhone, focuses $focuses',
    async ({ onPhone, focuses }) => {
      phone.value = onPhone
      await mountEditor(false, null, false)
      await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
      const focus = vi.spyOn(HTMLCanvasElement.prototype, 'focus')
      tabsBar.click('Budget', new MouseEvent('click', { detail: 1 }))
      expect(sheetTabs.switchSheet).toHaveBeenCalledWith('Budget')
      if (focuses) expect(focus).toHaveBeenCalled()
      else expect(focus).not.toHaveBeenCalled()
    },
  )
})

describe('following someone from a call', () => {
  it('follows where they look, and keeps following through clicks outside the sheet', async () => {
    const { root, unfollowed } = await mountEditor(true, 'ana@example.com', false)
    await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
    collab.users.value = [
      {
        user: 'ana@example.com',
        pid: 7,
        full_name: 'Ana',
        first_name: 'Ana',
        colour: 'blue',
        idleSince: null,
        sub_sheet: 'Budget',
        cell: null,
        view: { sheet: 'Budget', row: 40, col: 0, lastRow: 60, lastCol: 8 },
      },
    ]
    await vi.waitFor(() => expect(sheetTabs.switchSheet).toHaveBeenCalledWith('Budget'))
    expect(collab.shareFollowing).toHaveBeenLastCalledWith(7)

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await nextTick()
    expect(unfollowed).not.toHaveBeenCalled()

    root.firstElementChild!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await nextTick()
    expect(unfollowed).toHaveBeenCalled()
  })

  it('lets an avatar follow replace the call follow, and stops it on a tab you pick', async () => {
    const asked = ref<string | null>('ana@example.com')
    const { unfollowed } = await mountEditor(true, null, false, true, asked)
    unfollowed.mockImplementation(() => (asked.value = null))
    await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
    const someone = (user: string, pid: number, sheet: string) => ({
      user,
      pid,
      full_name: user,
      first_name: user,
      colour: 'blue',
      idleSince: null,
      sub_sheet: sheet,
      cell: { row: 1, col: 1 },
      view: null,
    })
    collab.users.value = [
      someone('ana@example.com', 7, 'Budget'),
      someone('ben@example.com', 9, 'Sheet1'),
    ]
    await vi.waitFor(() => expect(collab.shareFollowing).toHaveBeenLastCalledWith(7))

    tabsBar.peerClick('ben@example.com')
    await vi.waitFor(() => expect(sheetTabs.switchSheet).toHaveBeenLastCalledWith('Sheet1'))
    expect(unfollowed).toHaveBeenCalled()
    await nextTick()
    await nextTick()
    expect(asked.value).toBeNull()
    expect(collab.shareFollowing).toHaveBeenLastCalledWith(9)

    sheetTabs.setCurrentSheet('Budget')
    await nextTick()
    await nextTick()
    expect(collab.shareFollowing).toHaveBeenLastCalledWith(null)
  })
})

describe('opening a sheet', () => {
  function openLater() {
    let finish = (_state: string) => {}
    let fail = (_error: Error) => {}
    collab.open.mockImplementation(
      () =>
        new Promise<string>((resolve, reject) => {
          finish = resolve
          fail = reject
        }),
    )
    return { finish: (state: string) => finish(state), fail: (error: Error) => fail(error) }
  }

  it('looks editable from the first frame, and adds a tab asked for meanwhile once it opens', async () => {
    const opening = openLater()
    await mountEditor(false)
    expect(header.viewOnly).toBe(false)
    expect(toolbar.readOnly).toBe(false)
    expect(tabsBar.readOnly).toBe(false)

    tabsBar.addSheet()
    await nextTick()
    expect(sheetTabs.addSheet).not.toHaveBeenCalled()

    opening.finish('live')
    await vi.waitFor(() => expect(sheetTabs.addSheet).toHaveBeenCalledOnce())
    expect(header.viewOnly).toBe(false)
  })

  it.each([
    { changed: false, restores: true },
    { changed: true, restores: false },
  ])(
    'restores the last tab only when nothing was changed while it opened: changed $changed',
    async ({ changed, restores }) => {
      localStorage.setItem('sheets:last-tab:sheet-1', 'Budget')
      const opening = openLater()
      await mountEditor(false)
      if (changed) tabsBar.addSheet()

      opening.finish('live')
      await vi.waitFor(() => expect(sheetTabs.synced).toBeGreaterThan(0))
      await vi.waitFor(() => expect(sheetTabs.addSheet).toHaveBeenCalledTimes(changed ? 1 : 0))
      if (restores) expect(sheetTabs.switchSheet).toHaveBeenCalledWith('Budget')
      else expect(sheetTabs.switchSheet).not.toHaveBeenCalled()
    },
  )

  it('shows View only and inert tools from the first frame on a sheet you can only view', async () => {
    openLater()
    await mountEditor(false, null, true, false)

    expect(header.viewOnly).toBe(true)
    expect(toolbar.readOnly).toBe(true)
  })

  it('says so, and changes nothing, when the sheet cannot be opened for editing', async () => {
    const { toast } = await import('frappe-ui')
    const opening = openLater()
    await mountEditor(false)
    tabsBar.addSheet()

    opening.fail(new Error('offline'))
    await vi.waitFor(() => expect(toast.warning).toHaveBeenCalled())
    expect(sheetTabs.addSheet).not.toHaveBeenCalled()
  })
})
