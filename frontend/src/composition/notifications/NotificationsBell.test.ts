import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

import NotificationsBell from '@/composition/notifications/NotificationsBell.vue'
import { requireTestElement } from '@/platform/testing/dom'
import { TransportError } from '@/platform/transport'

const state = vi.hoisted(() => ({
  push: vi.fn(),
  markRead: vi.fn(),
  loadNode: vi.fn(),
  toastError: vi.fn(),
}))
vi.mock('@/platform/feedback', () => ({ toast: { error: state.toastError } }))
vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passthrough = defineComponent({
    inheritAttrs: false,
    setup(_props, { attrs, slots }) {
      return () => h('div', attrs, slots.default?.())
    },
  })
  const Button = defineComponent({
    inheritAttrs: false,
    props: {
      label: String,
    },
    emits: ['click'],
    setup(props, { attrs, emit, slots }) {
      return () =>
        h(
          'button',
          {
            ...attrs,
            onClick: (event: Event) => emit('click', event),
          },
          [props.label || slots.default?.(), slots.suffix?.()],
        )
    },
  })
  const Popover = defineComponent({
    emits: ['update:open'],
    setup(_props, { emit, slots }) {
      return () =>
        h('div', [
          h(
            'div',
            {
              onClick: () => emit('update:open', true),
            },
            slots.trigger?.(),
          ),
          slots.default?.(),
        ])
    },
  })
  const Avatar = defineComponent({
    props: { label: String, image: String },
    setup(props) {
      return () => h('span', { 'data-avatar': props.label })
    },
  })
  return {
    Avatar,
    Button,
    Popover,
    ScrollArea: passthrough,
    Skeleton: passthrough,
  }
})
vi.mock('@/apps/calendar', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    calendarArea: {
      icon: defineComponent({ setup: () => () => h('svg', { 'data-app-icon': 'calendar' }) }),
    },
  }
})
vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: state.push,
  }),
}))
vi.mock('@/apps/drive', () => ({
  DRIVE_ROLES: { read: 10, comment: 20, upload: 30, edit: 40, manage: 50 },
  driveNodeRoute: (node: { name: string }) => ({
    path: `/d/${node.name}/item`,
    state: { openingTitle: 'Title' },
  }),
  formatDriveBytes: (bytes: number) => `${bytes / 1024} KB`,
  driveNodeIcon: (node: { kind: string; content_doctype: string | null }) =>
    `file-icon-${node.content_doctype ?? node.kind}`,
  driveNodeIconTint: () => 'text-ink-gray-6',
  driveNotifications: () => ({
    test: 'feed',
  }),
  driveUnreadNotificationCount: () => ({
    test: 'count',
  }),
  markDriveNotificationsRead: () => ({
    test: 'mark-read',
  }),
  markAllDriveNotificationsRead: () => ({
    test: 'mark-all-read',
  }),
  loadDriveNodeSummary: state.loadNode,
}))
vi.mock('@/platform/session', async (actual) => {
  const session = await actual<typeof import('@/platform/session')>()
  return {
    ...session,
    useSession: () => ({ ...session.useSession(), user: { value: { id: 'maya@northwind.test' } } }),
  }
})
vi.mock('@/api', async () => ({
  api: (await import('@/composition/api')).api,
  useQuery: () => ({
    data: {
      unread: 1,
    },
    status: 'success',
    error: null,
  }),
  useInfiniteQuery: () => ({
    rows: [
      shareNotification(),
      mentionNotification(),
      commentNotification(),
      downloadNotification('notice-4', 'Ready'),
      downloadNotification('notice-5', 'Failed'),
      downloadNotification('notice-6', 'Expired'),
      agentNotification(),
      {
        name: 'recording-ready',
        read: 0,
        creation: null,
        message: {
          subject: 'Recording ready',
          detail: null,
          url: '/d/video',
          names: [],
          actor: null,
          app: null,
        },
      },
      {
        name: 'calendar-invite',
        read: 0,
        creation: null,
        message: {
          subject: 'Priya Shah invited you to Design review',
          template: '{0} invited you to {1}',
          detail: 'Tue 2 Dec, 3:00 PM',
          url: '/calendar/account/ih/day/2026/12/2?event=bc1',
          names: ['Priya Shah', 'Design review'],
          actor: {
            id: 'priya@northwind.test',
            full_name: 'Priya Shah',
            user_image: null,
            email: 'priya@northwind.test',
          },
          app: 'calendar',
        },
      },
    ],
    status: 'success',
    error: null,
    hasNext: false,
    isFetchingNext: false,
    refetch: vi.fn(),
    fetchNext: vi.fn(),
  }),
  useMutation: () => ({
    isPending: false,
    error: null,
    run: state.markRead,
  }),
}))
const cleanups: Array<() => void> = []
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup())
  state.push.mockReset()
  state.markRead.mockReset()
  state.loadNode.mockReset()
  state.toastError.mockReset()
  vi.restoreAllMocks()
})
describe('Notifications bell', () => {
  it('reads each notification as a sentence naming the person and the item', () => {
    const rows = notificationRows(mount())
    expect(rows[0]?.textContent).toContain('Theo Williams shared Beacon deck with you to comment')
    expect(rows[1]?.textContent).toContain('Theo Williams mentioned you in Q4 Roadmap')
    expect(rows[1]?.textContent).toContain('Can you check the numbers, @Maya Chen?')
    expect(rows[2]?.textContent).toContain('Theo Williams commented on Launch plan')
    expect(rows[2]?.textContent).toContain('The dates moved, @Theo Williams')
    for (const row of rows) {
      expect(row.textContent).not.toMatch(/share_add|share add|theo@northwind\.test/)
    }
  })
  it('names the agent a change came through, then the person, and no path', () => {
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Budget notes'),
    )

    expect(row?.textContent).toContain('Claude for Theo Williams edited Budget notes')
    expect(row?.textContent).not.toMatch(/\bvia\b/)
    expect(row?.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toBe('Theo Williams')
  })
  it('marks only unread rows, with a dot, and sets just the person and the item apart', () => {
    const rows = notificationRows(mount())
    const [unread, , read] = rows
    expect(unread?.className).not.toMatch(/bg-surface-amber/)
    expect(unread?.querySelector('[aria-label="Unread"]')).not.toBeNull()
    expect(read?.querySelector('[aria-label="Unread"]')).toBeNull()
    expect(
      [...(unread?.querySelectorAll('.font-medium') ?? [])].map((part) => part.textContent),
    ).toEqual(['Theo Williams', 'Beacon deck'])
  })
  it('shows who acted and what kind of item it is', () => {
    const [share] = notificationRows(mount())
    expect(share?.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toBe('Theo Williams')
    expect(share?.querySelector('.file-icon-Presentation')).not.toBeNull()
  })
  it('does not mark anything read when opened', async () => {
    const root = mount()
    const bell = requireTestElement(
      root.querySelector('[aria-label="Notifications"]'),
      HTMLButtonElement,
    )
    bell.click()
    await nextTick()
    expect(state.markRead).not.toHaveBeenCalled()
  })
  it('marks only the clicked row read before navigating to its node', async () => {
    state.markRead.mockResolvedValue({
      read: 1,
    })
    state.loadNode.mockResolvedValue({
      name: 'node-1',
      title: 'Plan',
      kind: 'document',
    })
    const root = mount()
    const row = [...root.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Beacon deck'),
    )
    row?.click()
    await nextTick()
    await nextTick()
    await nextTick()
    expect(state.markRead).toHaveBeenCalledWith({
      notifications: ['notice-1'],
    })
    expect(state.loadNode).toHaveBeenCalledWith('node-1')
    expect(state.push).toHaveBeenCalledWith({
      path: '/d/node-1/item',
      state: { openingTitle: 'Title' },
    })
    expect(state.markRead.mock.invocationCallOrder[0]!).toBeLessThan(
      state.loadNode.mock.invocationCallOrder[0]!,
    )
    expect(state.loadNode.mock.invocationCallOrder[0]!).toBeLessThan(
      state.push.mock.invocationCallOrder[0]!,
    )
  })
  it('tells the reader their zip is ready, and its row downloads the zip', async () => {
    state.markRead.mockResolvedValue({ read: 1 })
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Talks.zip is ready to download'),
    )

    expect(row?.textContent).toMatch(/2 KB · Available until \S/)
    row?.click()
    await vi.waitFor(() => expect(assign).toHaveBeenCalled())

    expect(state.markRead).toHaveBeenCalledWith({ notifications: ['notice-4'] })
    expect(assign).toHaveBeenCalledWith('/api/suite/drive/downloads/notice-4/content')
    expect(state.loadNode).not.toHaveBeenCalled()
  })
  it('opens a recording outcome after marking it read', async () => {
    const markRead = Promise.withResolvers<{ read: number }>()
    state.markRead.mockReturnValue(markRead.promise)
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Recording ready'),
    )
    row?.click()
    await nextTick()
    expect(state.markRead).toHaveBeenCalledWith({ notifications: ['recording-ready'] })
    expect(state.push).not.toHaveBeenCalled()

    markRead.resolve({ read: 1 })
    await vi.waitFor(() => expect(state.push).toHaveBeenCalledWith('/d/video'))
  })

  it('reads a Calendar invite with its sender and event set apart, and opens the event', async () => {
    state.markRead.mockResolvedValue({ read: 1 })
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Design review'),
    )

    expect(row?.textContent).toContain('Priya Shah invited you to Design review')
    expect(row?.textContent).toContain('Tue 2 Dec, 3:00 PM')
    expect(
      [...(row?.querySelectorAll('.font-medium') ?? [])].map((part) => part.textContent),
    ).toEqual(['Priya Shah', 'Design review'])
    expect(row?.querySelector('[data-avatar]')?.getAttribute('data-avatar')).toBe('Priya Shah')
    expect(row?.querySelector('[data-app-icon="calendar"]')).not.toBeNull()

    row?.click()
    await vi.waitFor(() =>
      expect(state.push).toHaveBeenCalledWith('/calendar/account/ih/day/2026/12/2?event=bc1'),
    )
    expect(state.markRead).toHaveBeenCalledWith({ notifications: ['calendar-invite'] })
  })
  it('says why a download could not be prepared', () => {
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Could not prepare Talks.zip'),
    )
    expect(row?.textContent).toContain('An item in folder Talks cannot be read')
  })
  it('says an expired zip has expired, and its row opens nothing', async () => {
    state.markRead.mockResolvedValue({ read: 1 })
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Talks.zip has expired'),
    )

    row?.click()
    await vi.waitFor(() =>
      expect(state.markRead).toHaveBeenCalledWith({ notifications: ['notice-6'] }),
    )

    expect(assign).not.toHaveBeenCalled()
  })

  it('does not download a ready zip that expires after the list loads', async ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
    state.markRead.mockResolvedValue({ read: 1 })
    const assign = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, assign })
    const row = notificationRows(mount()).find((button) =>
      button.textContent?.includes('Talks.zip is ready to download'),
    )
    expect(row?.textContent).toContain('Available until')

    vi.setSystemTime(new Date('2026-01-02T12:00:01Z'))
    row?.click()
    await nextTick()
    expect(state.markRead).toHaveBeenCalledWith({ notifications: ['notice-4'] })
    expect(assign).not.toHaveBeenCalled()
  })

  it('still opens a mention of a document the reader has no access to', async () => {
    state.loadNode.mockRejectedValue(
      new TransportError({ type: 'DriveNotFound', message: 'Not found', status: 404 }),
    )
    mount()
    await nextTick()
    const row = [...document.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('mentioned you in'),
    )

    row?.click()
    await vi.waitFor(() => expect(state.push).toHaveBeenCalled())

    const notification = mentionNotification()
    expect(state.push).toHaveBeenCalledWith({
      path: `/d/${notification.activity.node}/item`,
      state: { openingTitle: 'Title', mentionedBy: notification.actor.full_name },
    })
  })

  it('offers a retry, and no refused page, when the node could not be reached', async () => {
    const mention = () =>
      [...document.querySelectorAll('button')].find((button) =>
        button.textContent?.includes('mentioned you in'),
      )

    for (const failure of [
      new TypeError('Failed to fetch'),
      new TransportError({ type: 'Server', message: 'Down', status: 503 }),
      new TransportError({ type: 'Timeout', message: 'Busy', status: 429 }),
    ]) {
      state.loadNode.mockRejectedValueOnce(failure)
      state.toastError.mockClear()
      mount()
      await nextTick()
      mention()?.click()
      await vi.waitFor(() => expect(state.toastError).toHaveBeenCalledOnce())
      expect(state.push).not.toHaveBeenCalled()
      cleanups.splice(0).forEach((cleanup) => cleanup())
    }

    state.loadNode.mockResolvedValue({ name: 'node-2', title: 'Q4 Roadmap', kind: 'document' })
    const [, options] = state.toastError.mock.calls[0]!
    expect(options.action.label).toBe('Retry')
    options.action.onClick()
    await vi.waitFor(() => expect(state.push).toHaveBeenCalled())

    expect(state.push).toHaveBeenCalledWith({
      path: '/d/node-2/item',
      state: { openingTitle: 'Title' },
    })
  })

  it('marks every remaining row only through the explicit action', async () => {
    state.markRead.mockResolvedValue({
      read: 1,
    })
    const root = mount()
    const markAll = [...root.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Mark all read',
    )
    markAll?.click()
    await nextTick()
    expect(state.markRead).toHaveBeenCalledWith({
      all: true,
    })
    expect(state.push).not.toHaveBeenCalled()
  })
})
function mount(): HTMLElement {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(NotificationsBell)
  app.mount(root)
  cleanups.push(() => {
    app.unmount()
    root.remove()
  })
  return root
}
function notificationRows(root: HTMLElement): HTMLButtonElement[] {
  return [
    ...root.querySelectorAll<HTMLButtonElement>('[data-testid="notifications-popover"] button'),
  ].filter((button) => button.querySelector('.text-xs'))
}
function shareNotification() {
  return {
    ...notification('notice-1', 'share_add', 'Beacon deck', {
      principal: 'maya@northwind.test',
      old_role: null,
      new_role: 20,
    }),
    node_content_doctype: 'Presentation',
  }
}
function mentionNotification() {
  return notification('notice-2', 'comment', 'Q4 Roadmap', {
    thread: 'thread-1',
    comment: 'comment-1',
    resolved: false,
    excerpt: 'Can you check the numbers, @Maya Chen?',
    mentions: ['maya@northwind.test'],
  })
}
function commentNotification() {
  return readNotification('notice-3', 'comment', 'Launch plan', {
    thread: 'thread-2',
    comment: 'comment-2',
    resolved: false,
    excerpt: 'The dates moved, @Theo Williams',
    mentions: ['theo@northwind.test'],
  })
}
function agentNotification() {
  const edit = notification('notice-7', 'edit', 'Budget notes', {})
  return { ...edit, activity: { ...edit.activity, agent: { via: 'MCP', name: 'Claude' } } }
}
function readNotification(...args: Parameters<typeof notification>) {
  return { ...notification(...args), read: 1 }
}
function notification(
  name: string,
  action: string,
  title: string,
  detail: Record<string, unknown>,
) {
  return {
    name,
    read: 0,
    creation: new Date().toISOString(),
    node_title: title,
    node_kind: 'document',
    node_mime: null,
    node_content_doctype: null,
    actor: {
      id: 'theo@northwind.test',
      full_name: 'Theo Williams',
      user_image: null,
    },
    activity: {
      name: `activity-${name}`,
      node: 'node-1',
      action,
      actor: 'theo@northwind.test',
      at: new Date().toISOString(),
      via_link: null,
      client: null,
      detail,
    },
  }
}
function downloadNotification(name: string, status: 'Ready' | 'Failed' | 'Expired') {
  const ready = status === 'Ready'
  return {
    name,
    read: 0,
    creation: new Date().toISOString(),
    download: {
      name,
      title: 'Talks.zip',
      status,
      delivery: 'Inbox',
      size: ready ? 2048 : null,
      expires_at: new Date(Date.now() + (ready ? 86_400_000 : 0)).toISOString(),
      error: ready ? null : 'An item in folder Talks cannot be read',
      url: ready ? `/api/suite/drive/downloads/${name}/content` : null,
    },
  }
}
