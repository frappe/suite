import { afterEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App, type Ref } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import { railHidden } from '@/platform/rail'

import DrawSurface from './DrawSurface.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

interface Opened {
  mode: Ref<string>
  readable: Ref<boolean>
  editable: Ref<boolean>
  isPaused: Ref<boolean>
  hasUnsent: Ref<boolean>
  open: ReturnType<typeof vi.fn>
  reopen: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
}
const drawing = vi.hoisted(() => ({
  opened: fromPartial<Opened | null>(null),
  options: fromPartial<{ follow: () => string | null; onUnfollow: () => void } | null>(null),
  header: fromPartial<Record<string, unknown> | null>(null),
}))

vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Button: {
      render(this: { $attrs: { label: string } }) {
        return h('button', this.$attrs.label)
      },
    },
  }
})
vi.mock('@/apps/drive', () => ({
  DriveDocumentHeader: {
    inheritAttrs: false,
    render(this: { $attrs: Record<string, unknown> }) {
      drawing.header = { ...this.$attrs }
      return null
    },
    unmounted() {
      drawing.header = null
    },
  },
}))
vi.mock('@/platform/translation', () => ({ translate: (text: string) => text }))
vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
}))
const committed = vi.hoisted(() => ({ order: new Array<string>() }))
vi.mock('../App.vue', () => ({
  default: {
    setup(_props: unknown, { expose }: { expose: (value: unknown) => void }) {
      expose({ commitNow: () => committed.order.push('commit') })
      return () => null
    },
  },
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
        isPaused: ref(false),
        isUnreadable: ref(false),
        hasUnsent: ref(false),
        saveState: ref('clean'),
        collaborators: ref([]),
        room: ref(null),
        open: vi.fn(),
        reopen: vi.fn(),
        close: vi.fn(() => committed.order.push('close')),
      }
      drawing.opened = opened
      return opened
    },
  }
})

let app: App | null = null
const host = document.createElement('div')

function openDrawing(props: Record<string, unknown> = {}) {
  app = createApp(DrawSurface, { session: fromPartial<DocumentSession>({}), ...props })
  app.mount(host)
  return drawing.opened!
}

afterEach(() => {
  app?.unmount()
  app = null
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

it('reopens a failed drawing in place from its notice when it is in a call', async () => {
  const opened = openDrawing({ focused: true })
  opened.mode.value = 'failed'
  await nextTick()

  const reload = [...host.querySelectorAll('button')].find(
    (button) => button.textContent === 'Reload',
  )
  expect(reload).toBeDefined()
  reload!.click()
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
