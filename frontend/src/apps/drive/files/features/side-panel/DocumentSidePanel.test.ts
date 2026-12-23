import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

import type {
  DocumentComments,
  DocumentPanel,
  DocumentSession,
  DocumentThread,
  DocumentVersion,
} from '@/apps/drive'
import type { VersionRestored } from '@/platform/collab'
import { requireTestElement } from '@/platform/testing/dom'
import { translationPlugin } from '@/platform/translation'

import type { useCommentDrafts } from './comments/useCommentDrafts'
import { useDocumentComments } from './comments/useDocumentComments'
import DocumentSidePanel from './DocumentSidePanel.vue'

vi.mock('frappe-ui', async () => {
  const { defineComponent: define, h: render, ref: state } = await import('vue')
  const emptyComponent = { render: () => null }
  return {
    Avatar: emptyComponent,
    Dropdown: define({
      props: { options: fromPartial<() => { label: string; onClick: () => void }[]>(Array) },
      setup:
        (props, { slots }) =>
        () =>
          render('div', [
            slots.default?.(),
            props.options?.map((option) =>
              render('button', { role: 'menuitem', onClick: option.onClick }, option.label),
            ),
          ]),
    }),
    LoadingIndicator: emptyComponent,
    Textarea: emptyComponent,
    Tooltip: emptyComponent,
    Button: define({
      props: { label: String },
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          render('button', { onClick: () => emit('click') }, props.label),
    }),
    TextInput: define({
      props: { modelValue: String },
      emits: ['update:modelValue'],
      setup(props, { emit, expose }) {
        const input = state<HTMLInputElement | null>(null)
        expose({ focus: () => input.value?.focus() })
        function write(event: Event) {
          emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value)
        }

        return () => render('input', { ref: input, value: props.modelValue, onInput: write })
      },
    }),
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  }
})

vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/drive')>()),
  formatDriveDateTime: String,
}))

interface NamingPanel {
  nameVersion(): Promise<void>
  reloadVersions(): Promise<void>
}

let mounted: App | null = null
const noDrafts = fromPartial<ReturnType<typeof useCommentDrafts>>({ drafts: ref([]) })

function noComments(drafts = noDrafts) {
  return fromPartial<DocumentComments>({
    threads: ref([]),
    readAt: ref(1),
    refresh: async () => {},
    actions: {},
    drafts,
  })
}

afterEach(() => {
  mounted?.unmount()
  document.body.replaceChildren()
})

interface VersionsPage {
  rows: DocumentVersion[]
  next_cursor: string | null
}

async function openVersionsPanel({
  isRefusingVersions = false,
  list = async (): Promise<VersionsPage> => ({ rows: [], next_cursor: null }),
} = {}) {
  const steps: string[] = []
  const outsideButton = document.createElement('button')
  const session = fromPartial<DocumentSession>({
    comments: {},
    versions: {
      list,
      create: async (kind: string, label: string) => {
        if (isRefusingVersions) {
          document.body.append(outsideButton)
          outsideButton.focus()
          throw new Error('offline')
        }

        steps.push(`took ${kind} "${label}"`)
      },
    },
  })
  const panel = ref<NamingPanel | null>(null)
  const viewed = ref<DocumentVersion | null>(null)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() =>
    h(DocumentSidePanel, {
      ref: panel,
      panel: 'versions',
      previewedVersion: viewed.value,
      session,
      canComment: true,
      canEditDocument: false,
      canShare: false,
      canRestoreVersion: false,
      canSaveVersion: false,
      isRestoringVersion: false,
      comments: noComments(),
      places: null,
      noun: 'document',
      saveFirst: async () => {
        steps.push('saved')
      },
    }),
  )
  app.use(translationPlugin).mount(host)
  mounted = app
  await panel.value?.nameVersion()
  async function view(version: DocumentVersion) {
    viewed.value = version
    await nextTick()
  }

  return { steps, view, reload: () => panel.value?.reloadVersions() }
}

function nameBox() {
  return document.querySelector<HTMLInputElement>('input[aria-label="Version name"]')
}

async function press(key: string) {
  nameBox()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await nextTick()
}

async function type(text: string) {
  const box = nameBox()
  if (!box) {
    throw new Error('no name box')
  }

  box.value = text
  box.dispatchEvent(new Event('input'))
  await nextTick()
}

async function settled() {
  await new Promise((resolve) => setTimeout(resolve))
  await nextTick()
}

describe('naming a version in the Versions panel', () => {
  it('opens a name box on Current version with the cursor in it', async () => {
    await openVersionsPanel()

    const currentRow = document.querySelector('[data-document-side-panel] ul > li')
    expect([document.activeElement === nameBox(), nameBox()?.closest('li')]).toEqual([
      true,
      currentRow,
    ])
  })

  it('saves the edits, then takes a version under the typed name, on Enter', async () => {
    const { steps } = await openVersionsPanel()

    await type('  Before the review ')
    await press('Enter')
    await settled()

    expect([steps, nameBox()]).toEqual([['saved', 'took named "Before the review"'], null])
  })

  it('takes nothing and closes the box on Esc', async () => {
    const { steps } = await openVersionsPanel()

    await type('Before the review')
    await press('Escape')
    await settled()

    expect([steps, nameBox()]).toEqual([[], null])
  })

  it('saves the edits, then takes a version under the typed name, when focus leaves the box', async () => {
    const { steps } = await openVersionsPanel()

    await type('Before the review')
    nameBox()?.blur()
    await settled()

    expect([steps, nameBox()]).toEqual([['saved', 'took named "Before the review"'], null])
  })

  it('takes nothing and closes the box on Enter with an empty name', async () => {
    const { steps } = await openVersionsPanel()

    await type('   ')
    await press('Enter')
    await settled()

    expect([steps, nameBox()]).toEqual([[], null])
  })

  it('closes the box when another version is viewed with no name typed', async () => {
    const { view } = await openVersionsPanel()

    await type('   ')
    await view(fromPartial<DocumentVersion>({ seq: 1, kind: 'auto', label: null }))

    expect(nameBox()).toBeNull()
  })

  it('keeps the box and its name when another version is viewed', async () => {
    const { view } = await openVersionsPanel()

    await type('Before the review')
    await view(fromPartial<DocumentVersion>({ seq: 1, kind: 'auto', label: null }))

    expect(nameBox()?.value).toBe('Before the review')
  })

  it('leaves the shown version and opens Versions to name one, from another panel', async () => {
    const panel = ref<NamingPanel | null>(null)
    const shownPanel = ref<DocumentPanel | null>('comments')
    const viewed = ref<DocumentVersion | null>(
      fromPartial<DocumentVersion>({ seq: 1, kind: 'auto', label: null }),
    )
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(() =>
      h(DocumentSidePanel, {
        ref: panel,
        panel: shownPanel.value,
        'onUpdate:panel': (next: DocumentPanel | null) => (shownPanel.value = next),
        previewedVersion: viewed.value,
        'onUpdate:previewedVersion': (next: DocumentVersion | null) => (viewed.value = next),
        session: fromPartial<DocumentSession>({
          comments: { list: async () => [] },
          versions: { list: async () => ({ rows: [], next_cursor: null }) },
        }),
        canComment: true,
        canEditDocument: false,
        canShare: false,
        canRestoreVersion: false,
        canSaveVersion: true,
        isRestoringVersion: false,
        comments: noComments(),
        places: null,
        noun: 'document',
        saveFirst: async () => {},
      }),
    )
    app.use(translationPlugin).mount(host)
    mounted = app

    await panel.value?.nameVersion()

    expect([shownPanel.value, viewed.value, document.activeElement === nameBox()]).toEqual([
      'versions',
      null,
      true,
    ])
  })

  it('keeps the box, the name and the cursor when the version fails to save', async () => {
    const { steps } = await openVersionsPanel({ isRefusingVersions: true })

    await type('Before the review')
    await press('Enter')
    await settled()

    expect([steps, nameBox()?.value, document.activeElement === nameBox()]).toEqual([
      ['saved'],
      'Before the review',
      true,
    ])
  })

  it('keeps the box and the name, but leaves the cursor where it went, when a save on leaving fails', async () => {
    await openVersionsPanel({ isRefusingVersions: true })

    await type('Before the review')
    nameBox()?.blur()
    await settled()
    await settled()

    expect([nameBox()?.value, document.activeElement === nameBox()]).toEqual([
      'Before the review',
      false,
    ])
  })
})

describe('Escape over a shown version', () => {
  function panelShowing(version: DocumentVersion | null) {
    const backs: string[] = []
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(() =>
      h(DocumentSidePanel, {
        panel: 'versions',
        previewedVersion: version,
        onBack: () => backs.push('back'),
        session: fromPartial<DocumentSession>({
          versions: { list: async () => ({ rows: [], next_cursor: null }) },
        }),
        canComment: true,
        canEditDocument: false,
        canShare: false,
        canRestoreVersion: false,
        canSaveVersion: false,
        isRestoringVersion: false,
        comments: noComments(),
        places: null,
        noun: 'document',
        saveFirst: async () => {},
      }),
    )
    app.use(translationPlugin).mount(host)
    mounted = app
    return backs
  }

  function pressEscape() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  }

  const shown = fromPartial<DocumentVersion>({ seq: 1, kind: 'auto', label: null })

  it('goes back once a version is shown, and not with none shown', () => {
    const fromShown = panelShowing(shown)
    pressEscape()
    mounted?.unmount()
    const fromNone = panelShowing(null)
    pressEscape()

    expect([fromShown, fromNone]).toEqual([['back'], []])
  })

  it('leaves the key to a dialog or menu open over the version', () => {
    const backs = panelShowing(shown)
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    pressEscape()

    expect(backs).toEqual([])
  })
})

describe('a version restored by someone else', () => {
  it('tells the person in the app’s word, and lists the versions again', async () => {
    const reads: string[] = []
    const panel = ref<{ tellRestoredByOther(restored: VersionRestored): Promise<void> } | null>(
      null,
    )
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(() =>
      h(DocumentSidePanel, {
        ref: panel,
        panel: 'versions',
        previewedVersion: null,
        session: fromPartial<DocumentSession>({
          versions: {
            list: async () => {
              reads.push('versions')
              return { rows: [], next_cursor: null }
            },
          },
        }),
        canComment: true,
        canEditDocument: false,
        canShare: false,
        canRestoreVersion: false,
        canSaveVersion: false,
        isRestoringVersion: false,
        comments: noComments(),
        places: null,
        noun: 'presentation',
        saveFirst: async () => {},
      }),
    )
    app.use(translationPlugin).mount(host)
    mounted = app
    await settled()
    reads.length = 0

    await panel.value?.tellRestoredByOther({ by: null, version: null })
    await settled()

    expect([vi.mocked(toast.info).mock.lastCall, reads]).toEqual([
      ['Someone restored an earlier version of this presentation'],
      ['versions'],
    ])
  })
})

describe('renaming a version in the Versions panel', () => {
  const automatic = fromPartial<DocumentVersion>({
    seq: 2,
    kind: 'auto',
    pinned: 0,
    creation: null,
    actor: 'ana@example.com',
    person: {
      id: 'ana@example.com',
      full_name: 'Ana Silva',
      user_image: null,
      email: null,
      is_guest: false,
    },
  })

  async function openViewingPanel(canSaveVersion: boolean, update = async () => {}) {
    const viewed = ref(automatic)
    const shown: (string | null | undefined)[] = []
    const session = fromPartial<DocumentSession>({
      comments: {},
      versions: {
        list: async () => ({ rows: [automatic], next_cursor: null }),
        update,
      },
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp(() =>
      h(DocumentSidePanel, {
        panel: 'versions',
        previewedVersion: viewed.value,
        'onUpdate:previewedVersion': (version: DocumentVersion | null) =>
          shown.push(version?.label),
        session,
        canComment: true,
        canEditDocument: false,
        canShare: false,
        canRestoreVersion: false,
        canSaveVersion,
        isRestoringVersion: false,
        comments: noComments(),
        places: null,
        noun: 'document',
        saveFirst: async () => {},
      }),
    )
    app.use(translationPlugin).mount(host)
    mounted = app
    await settled()
    return { host, shown, viewed }
  }

  function renameItem(host: Element) {
    return [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (item) => item.textContent === 'Name this version',
    )
  }

  async function renameTo(host: Element, name: string) {
    renameItem(host)!.click()
    await nextTick()
    const box = document.querySelector<HTMLInputElement>('input[aria-label="New version name"]')!
    box.value = name
    box.dispatchEvent(new Event('input'))
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settled()
  }

  it('gives the version being viewed its new name', async () => {
    const { host, shown } = await openViewingPanel(true)

    await renameTo(host, 'Before the review')

    expect(shown).toEqual(['Before the review'])
  })

  it('keeps a newer selection when a pending rename finishes', async () => {
    const rename = Promise.withResolvers<void>()
    const update = vi.fn(() => rename.promise)
    const { host, shown, viewed } = await openViewingPanel(true, update)

    await renameTo(host, 'Before the review')
    expect(update).toHaveBeenCalledOnce()
    viewed.value = { ...automatic, seq: 9 }
    await nextTick()
    rename.resolve()

    await vi.waitFor(() => expect(host.textContent).toContain('Before the review'))
    expect(shown).toEqual([])
  })

  it('offers no Rename to someone who can’t save versions', async () => {
    const { host } = await openViewingPanel(false)

    expect(renameItem(host)).toBeUndefined()
  })
})

function panelWhileVersionsLoad(kind: DocumentPanel) {
  const started: string[] = []
  const shown = ref<DocumentPanel | null>(kind)
  const panel = ref<{ startDocumentComment(): Promise<void>; reloadVersions(): void } | null>(null)
  const session = fromPartial<DocumentSession>({
    nodeId: 'doc-1',
    comments: {},
    versions: { list: () => new Promise(() => {}) },
  })
  const drafts = fromPartial<ReturnType<typeof useCommentDrafts>>({
    drafts: ref([]),
    start: (anchor: string) => started.push(anchor),
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() =>
    h(DocumentSidePanel, {
      ref: panel,
      panel: shown.value,
      'onUpdate:panel': (opened: DocumentPanel | null) => {
        shown.value = opened
      },
      previewedVersion: null,
      session,
      canComment: true,
      canEditDocument: false,
      canShare: false,
      canRestoreVersion: false,
      canSaveVersion: false,
      isRestoringVersion: false,
      comments: noComments(drafts),
      places: null,
      noun: 'document',
      saveFirst: async () => {},
    }),
  )
  app.use(translationPlugin).mount(host)
  mounted = app
  return { panel, host, started }
}

describe('the Comments panel while versions load', () => {
  it('starts a whole-document comment from the Versions panel before its versions arrive', async () => {
    const { panel, started } = panelWhileVersionsLoad('versions')
    await nextTick()

    await panel.value!.startDocumentComment()

    expect(started).toHaveLength(1)
  })

  it('keeps the comments shown while versions reload behind them', async () => {
    const { panel, host } = panelWhileVersionsLoad('comments')
    await nextTick()

    panel.value!.reloadVersions()
    await nextTick()

    expect([
      host.textContent?.includes('Loading…'),
      host.textContent?.includes('Add a comment'),
    ]).toEqual([false, true])
  })
})

const LEFT_ELSEWHERE = fromPartial<DocumentThread>({
  name: 'whole',
  resolved: false,
  comments: [
    {
      name: 'c1',
      author: 'ben@x.com',
      author_name: null,
      person: { full_name: 'Ben Ito' },
      content: 'Looks good overall',
      creation: new Date().toISOString(),
    },
  ],
})

function panelOverThreads(
  isShown: (panel: DocumentPanel | null) => boolean,
  first: DocumentPanel | null,
  answers: (() => DocumentThread[])[] = [() => []],
) {
  const reads: number[] = []
  const session = fromPartial<DocumentSession>({
    nodeId: 'node-1',
    comments: {
      list: async () => {
        reads.push(1)
        const answer = answers.length > 1 ? answers.shift()! : answers[0]
        return { threads: answer() }
      },
    },
    versions: { list: async () => ({ rows: [], next_cursor: null }) },
  })
  const panel = ref<DocumentPanel | null>(first)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    setup() {
      const comments = useDocumentComments(session, {
        isShown: () => isShown(panel.value),
        isOpen: () => panel.value === 'comments',
      })
      return () =>
        h(DocumentSidePanel, {
          panel: panel.value,
          previewedVersion: null,
          session,
          canComment: true,
          canEditDocument: false,
          canShare: false,
          canRestoreVersion: false,
          canSaveVersion: false,
          isRestoringVersion: false,
          comments,
          places: null,
          noun: 'document',
          saveFirst: async () => {},
        })
    },
  })
  app.use(translationPlugin).mount(host)
  mounted = app
  return { panel, reads, host }
}

const allowed = () => true
const whileOpen = (panel: DocumentPanel | null) => panel === 'comments'

describe('reading the threads the Comments panel shows', () => {
  it('reads them again on opening Comments when the first read failed', async () => {
    const failed = () => {
      throw new Error('offline')
    }
    const { panel, reads, host } = panelOverThreads(allowed, null, [failed, () => [LEFT_ELSEWHERE]])
    await settled()

    panel.value = 'comments'
    await settled()

    expect([reads.length, host.textContent?.includes('Looks good overall')]).toEqual([2, true])
  })

  it('shows a comment left elsewhere on opening Comments, with no room to say it changed', async () => {
    const { panel, reads, host } = panelOverThreads(allowed, null, [
      () => [],
      () => [LEFT_ELSEWHERE],
    ])
    await settled()

    panel.value = 'comments'
    await settled()

    expect([reads.length, host.textContent?.includes('Looks good overall')]).toEqual([2, true])
  })

  it('reads them once for each opening of Comments, where comments are allowed', async () => {
    const { panel, reads } = panelOverThreads(allowed, null)
    await settled()
    const beforeOpening = reads.length

    for (const next of ['comments', null, 'versions', 'comments'] as const) {
      panel.value = next
      await settled()
    }

    expect([beforeOpening, reads.length]).toEqual([1, 3])
  })

  it('reads them once for each opening of Comments, where they are read only while open', async () => {
    const { panel, reads } = panelOverThreads(whileOpen, null)
    await settled()

    for (const next of ['comments', null, 'comments'] as const) {
      panel.value = next
      await settled()
    }

    expect(reads).toHaveLength(2)
  })

  it('reads them once when the panel starts on Comments', async () => {
    const { reads } = panelOverThreads(allowed, 'comments')
    await settled()

    expect(reads).toHaveLength(1)
  })
})

describe('the versions list end', () => {
  let isEndShown = false
  let intersect: IntersectionObserverCallback | null = null

  function versionAt(seq: number) {
    return fromPartial<DocumentVersion>({
      seq,
      kind: 'auto',
      creation: null,
      actor: 'ana@example.com',
      person: { id: 'ana@example.com', full_name: 'Ana Silva', user_image: null },
    })
  }

  function page(seq: number, nextCursor: string | null): VersionsPage {
    return { rows: [versionAt(seq)], next_cursor: nextCursor }
  }

  async function scrollEnd(isShown: boolean) {
    isEndShown = isShown
    intersect?.(
      [fromPartial<IntersectionObserverEntry>({ isIntersecting: isShown })],
      fromPartial<IntersectionObserver>({}),
    )
    await settled()
  }

  beforeEach(() => {
    isEndShown = false
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersect = callback
        }
        observe() {
          queueMicrotask(() => void scrollEnd(isEndShown))
        }
        disconnect() {}
      },
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads while the end stays in view, and stops once new rows push it away', async () => {
    const reads: (string | undefined)[] = []
    await openVersionsPanel({
      list: async (cursor?: string) => {
        reads.push(cursor)
        if (cursor === 'page-3') {
          isEndShown = false
          return page(1, 'page-4')
        }

        if (cursor === 'page-2') {
          return page(2, 'page-3')
        }

        if (cursor) {
          return page(0, null)
        }

        return page(3, 'page-2')
      },
    })

    await scrollEnd(true)
    await settled()

    const rows = document.querySelectorAll('section li').length
    expect([reads, rows]).toEqual([[undefined, 'page-2', 'page-3'], 3])
  })

  it('drops a page that a reload replaced while it loaded, and loads on from the reload', async () => {
    const olderPage = Promise.withResolvers<VersionsPage>()
    let lists = 0
    const { reload } = await openVersionsPanel({
      list: async (cursor?: string) => {
        if (cursor === 'after-reload') {
          return page(2, null)
        }

        if (cursor) {
          return olderPage.promise
        }

        lists += 1
        if (lists === 1) {
          return page(3, 'page-2')
        }

        return { rows: [versionAt(5), versionAt(4), versionAt(3)], next_cursor: 'after-reload' }
      },
    })

    await scrollEnd(true)
    await reload()
    await settled()
    olderPage.resolve({ rows: [versionAt(8), versionAt(7)], next_cursor: null })
    await settled()

    expect(document.querySelectorAll('section li')).toHaveLength(4)
  })

  it('tries a failed page again only after the end leaves view and comes back', async () => {
    const reads: (string | undefined)[] = []
    await openVersionsPanel({
      list: async (cursor?: string) => {
        reads.push(cursor)
        if (cursor) {
          throw new Error('offline')
        }

        return page(1, 'page-2')
      },
    })

    await scrollEnd(true)
    const afterFailure = [...reads]
    await scrollEnd(false)
    await scrollEnd(true)

    expect([afterFailure, reads]).toEqual([
      [undefined, 'page-2'],
      [undefined, 'page-2', 'page-2'],
    ])
  })
})
