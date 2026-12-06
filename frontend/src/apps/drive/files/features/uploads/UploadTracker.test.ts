import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { computed, createApp, defineComponent, h, reactive, type App } from 'vue'

import type { UploadEntry, UploadQueue, UploadState } from './queue'
import UploadTracker from './UploadTracker.vue'

vi.mock('frappe-ui', () => ({
  Alert: defineComponent({
    props: ['title', 'description', 'primaryAction', 'secondaryAction'],
    setup: (props) => () =>
      h('div', { 'data-slot': 'alert' }, [
        h('p', props.title),
        h('p', props.description),
        props.secondaryAction &&
          h('button', { onClick: props.secondaryAction.onClick }, props.secondaryAction.label),
      ]),
  }),
  Button: defineComponent({
    props: ['label'],
    setup:
      (props, { attrs }) =>
      () =>
        h('button', attrs, props.label),
  }),
  Progress: defineComponent({ setup: () => () => h('div', { 'data-slot': 'progress' }) }),
}))

const settings = vi.hoisted(() => ({ openSettings: vi.fn() }))
vi.mock('@/platform/settings', () => settings)

vi.mock('@/apps/drive', () => ({
  driveNodeRoute: ({ name }: { name: string }) => ({ path: `/d/${name}` }),
}))

const RouterLink = defineComponent({
  props: ['to'],
  setup:
    (props, { slots }) =>
    () =>
      h('a', { href: props.to.path }, slots.default?.()),
})

const MB = 1024 * 1024

function entry(state: UploadState, fields: Partial<UploadEntry> = {}): UploadEntry {
  return {
    id: `${state}-${Math.random()}`,
    title: `${state}.bin`,
    size: 10 * MB,
    parent: 'folder',
    replaces: null,
    state,
    sent: state === 'done' ? 10 * MB : 4 * MB,
    error: state === 'failed' ? 'It failed.' : null,
    retryable: true,
    note: null,
    node: state === 'done' ? 'n1' : null,
    offline: false,
    ...fields,
  }
}

function fakeQueue(rows: UploadEntry[], state: Partial<UploadQueue['state']> = {}): UploadQueue {
  const list = reactive(rows)
  const sent = list.reduce((sum, row) => sum + row.sent, 0)
  const total = list.reduce((sum, row) => sum + row.size, 0)
  return fromAny({
    entries: computed(() => list),
    state: reactive({
      halted: null,
      preparing: 0,
      folders: { created: 0, total: 0 },
      reading: null,
      seen: true,
      trackerOpen: true,
      trackerMounted: false,
      showDone: false,
      ...state,
    }),
    indicator: computed(() => ({
      fraction: total ? sent / total : 0,
      tone: 'running' as const,
      attention: false,
      bytes: { sent, total },
    })),
    markSeen: vi.fn(),
    setTrackerMounted: vi.fn(),
  })
}

let app: App | null = null
function mount(queue: UploadQueue) {
  const root = document.createElement('div')
  app = createApp(UploadTracker, { queue })
  app.component('RouterLink', RouterLink)
  app.mount(root)
  return {
    heading: root.querySelector('h2')?.textContent?.trim(),
    summary: root.querySelector("[data-slot='upload-summary']")?.textContent?.trim() ?? null,
    root,
  }
}

afterEach(() => {
  app?.unmount()
  app = null
})

describe('Upload tracker header', () => {
  it.each([
    {
      rows: [entry('uploading'), entry('held')],
      heading: 'Uploading 2 files',
      summary: '8 MB of 20 MB',
    },
    {
      rows: [entry('held'), entry('held')],
      state: { halted: 'Full' },
      heading: 'Upload paused',
      summary: '8 MB of 20 MB',
    },
    {
      rows: [entry('reconnecting'), entry('reconnecting')],
      heading: 'Waiting for connection',
      summary: '8 MB of 20 MB',
    },
    { rows: [entry('interrupted'), entry('done')], heading: '1 upload stopped', summary: null },
    {
      rows: [entry('failed'), entry('failed'), entry('done')],
      heading: '2 uploads failed',
      summary: null,
    },
    { rows: [entry('done')], heading: '1 file uploaded', summary: null },
    { rows: [entry('done'), entry('skipped')], heading: 'Uploads', summary: null },
    {
      rows: [],
      state: { reading: { found: 3 } },
      heading: 'Reading folder…',
      summary: '3 files found',
    },
    {
      rows: [],
      state: { preparing: 1, folders: { created: 1, total: 4 } },
      heading: 'Creating folders…',
      summary: '1 of 4',
    },
  ])('says $heading', ({ rows, state, heading, summary }) => {
    const shown = mount(fakeQueue(rows, state))
    expect([shown.heading, shown.summary]).toEqual([heading, summary])
  })
})

describe('Upload tracker rows', () => {
  it('shows the bytes and bar of a lone file on its row only', () => {
    const bars = (root: Element | null) => root?.querySelectorAll("[data-slot='progress']").length
    const one = mount(fakeQueue([entry('uploading')]))
    expect(one.heading).toBe('Uploading 1 file')
    expect(one.summary ?? '').not.toContain('MB')
    expect(bars(one.root.querySelector('header'))).toBe(0)
    const row = one.root.querySelector("[data-slot='upload-entry']")
    expect(row?.querySelector("[data-slot='upload-status']")?.textContent?.trim()).toBe(
      '4 MB of 10 MB',
    )
    expect(bars(row)).toBe(1)
    app!.unmount()

    const many = mount(fakeQueue([entry('uploading'), entry('uploading'), entry('done')]))
    expect(many.summary).toMatch(/^18 MB of 30 MB/)
    expect(bars(many.root.querySelector('header'))).toBe(1)
  })

  it('links a finished upload to its file', () => {
    const linked = mount(fakeQueue([entry('done')]))
    expect(linked.root.querySelector('a')?.getAttribute('href')).toBe('/d/n1')
  })

  it('closes only once nothing is uploading, and marks a finished upload without a Remove', () => {
    const close = (shown: ReturnType<typeof mount>) =>
      shown.root.querySelector('header button[aria-label="Close uploads"]')
    const removes = (shown: ReturnType<typeof mount>) =>
      [...shown.root.querySelectorAll('li button[aria-label^="Remove"]')].map((button) =>
        button.getAttribute('aria-label'),
      )

    expect(close(mount(fakeQueue([entry('uploading'), entry('done')])))).toBeNull()
    app!.unmount()
    expect(close(mount(fakeQueue([], { reading: { found: 3 } })))).toBeNull()
    app!.unmount()

    const over = mount(fakeQueue([entry('done'), entry('failed')]))
    expect(close(over)?.getAttribute('aria-label')).toBe('Close uploads')
    expect(over.root.querySelectorAll("[data-slot='upload-done']")).toHaveLength(1)
    expect(removes(over)).toEqual(['Remove failed.bin'])
  })

  it('a full Drive says what to do, without a second Retry all', () => {
    const rows = [entry('held'), entry('held')]
    const shown = mount(fakeQueue(rows, { halted: 'This upload exceeds the Drive root quota' }))
    const alert = shown.root.querySelector("[data-slot='alert']")!
    expect(alert.textContent).toBe('Storage is fullFree up space, then retry.Manage storage')
    alert.querySelector('button')!.click()
    expect(settings.openSettings).toHaveBeenCalledWith('account.storage')
    const header = shown.root.querySelector('header')!
    expect(
      [...header.querySelectorAll('button')].map((button) => button.textContent),
    ).not.toContain('Retry all')
  })
})

describe('Upload tracker collapse', () => {
  const toggle = (root: Element) =>
    root.querySelector<HTMLButtonElement>('header button[aria-expanded]')!
  const rows = (root: Element) => root.querySelectorAll("[data-slot='upload-entry']").length
  const tick = () => new Promise((resolve) => setTimeout(resolve))

  it('folds to the heading and overall progress while uploads run, and unfolds again', async () => {
    const shown = mount(fakeQueue([entry('uploading'), entry('uploading'), entry('done')]))
    expect(toggle(shown.root).getAttribute('aria-expanded')).toBe('true')
    expect(toggle(shown.root).getAttribute('aria-label')).toBe('Collapse uploads')
    expect(rows(shown.root)).toBe(3)

    toggle(shown.root).click()
    await tick()
    expect(toggle(shown.root).getAttribute('aria-expanded')).toBe('false')
    expect(toggle(shown.root).getAttribute('aria-label')).toBe('Expand uploads')
    expect(rows(shown.root)).toBe(0)
    expect(shown.root.querySelector('h2')?.textContent?.trim()).toBe('Uploading 2 files')
    expect(shown.root.querySelectorAll("header [data-slot='progress']")).toHaveLength(1)

    toggle(shown.root).click()
    await tick()
    expect(toggle(shown.root).getAttribute('aria-expanded')).toBe('true')
    expect(rows(shown.root)).toBe(3)
  })

  it('keeps the progress bar of a lone upload in the folded header', async () => {
    const lone = mount(fakeQueue([entry('uploading')]))
    toggle(lone.root).click()
    await tick()
    expect(lone.root.querySelectorAll("header [data-slot='progress']")).toHaveLength(1)
  })

  it('counts new failures in the folded header', async () => {
    const queue = fakeQueue([entry('uploading'), entry('uploading')])
    const shown = mount(queue)
    toggle(shown.root).click()
    await tick()
    queue.entries.value[0]!.state = 'failed'
    await tick()
    expect(shown.root.querySelector("[data-slot='upload-summary']")?.textContent).toMatch(
      /· 1 upload failed$/,
    )
  })

  it('says storage is full when folded while the queue waits on quota', async () => {
    const queue = fakeQueue([entry('held'), entry('queued')], {
      halted: 'This upload exceeds the Drive root quota',
    })
    const shown = mount(queue)
    toggle(shown.root).click()
    await tick()
    expect(shown.root.querySelector('h2')?.textContent?.trim()).toBe('Upload paused')
    expect(shown.root.querySelector("[data-slot='upload-summary']")?.textContent?.trim()).toBe(
      'Storage is full · 8 MB of 20 MB',
    )
  })

  it('opens expanded again for the next batch after it was closed', async () => {
    const queue = fakeQueue([entry('done')])
    const shown = mount(queue)
    toggle(shown.root).click()
    await tick()
    queue.state.trackerOpen = false
    await tick()
    queue.state.trackerOpen = true
    await tick()
    expect(toggle(shown.root).getAttribute('aria-expanded')).toBe('true')
    expect(rows(shown.root)).toBe(1)
  })
})
