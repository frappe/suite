import { createPinia } from 'pinia'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  RouterView,
  type Router,
} from 'vue-router'

import type { CreatedEvent, NewEventDraft } from '@/apps/calendar'
import { format } from '@/platform/translation/format'

const fading = vi.hoisted(() => ({ finish: () => {} }))

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
})

vi.mock('frappe-ui', async () => {
  const { default: Combobox } =
    await import('../../../../../node_modules/frappe-ui/src/components/Combobox/Combobox.vue')
  const { useDismissOnBack } =
    await import('../../../../../node_modules/frappe-ui/src/composables/useDismissOnBack')
  const { defineComponent, h, Teleport, watch } = await import('vue')
  const passthrough = defineComponent({
    inheritAttrs: false,
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return {
    useDismissOnBack,
    Button: defineComponent({
      props: { label: String, disabled: Boolean },
      emits: ['click'],
      setup:
        (props, { slots, emit }) =>
        () =>
          h('button', { disabled: props.disabled, onClick: () => emit('click') }, [
            props.label,
            slots.default?.(),
          ]),
    }),
    Dialog: defineComponent({
      props: {
        open: Boolean,
        title: String,
        message: String,
        actions: Array<{ label: string; onClick?: (context: { close: () => void }) => void }>,
      },
      emits: ['update:open', 'after-leave'],
      setup: (props, { slots, emit }) => {
        watch(
          () => props.open,
          (open) => {
            if (!open) fading.finish = () => emit('after-leave')
          },
        )
        return () =>
          h(Teleport, { to: 'body' }, [
            props.open
              ? h('div', { role: 'dialog' }, [
                  props.title,
                  props.message,
                  slots.default?.(),
                  slots.actions?.() ??
                    (props.actions ?? []).map((action) =>
                      h(
                        'button',
                        {
                          onClick: () =>
                            action.onClick?.({ close: () => emit('update:open', false) }),
                        },
                        action.label,
                      ),
                    ),
                  h('button', { 'data-dismiss': '', onClick: () => emit('update:open', false) }),
                ])
              : null,
          ])
      },
    }),
    FormControl: defineComponent({
      props: { modelValue: [String, Number, Boolean] },
      emits: ['update:modelValue'],
      setup:
        (props, { emit }) =>
        () =>
          h('input', {
            value: props.modelValue,
            onInput: (event: Event) =>
              // SAFETY: the handler is bound to this input element.
              emit('update:modelValue', (event.target as HTMLInputElement).value),
          }),
    }),
    Badge: passthrough,
    Checkbox: passthrough,
    Select: passthrough,
    Textarea: passthrough,
    TimePicker: passthrough,
    Avatar: passthrough,
    BottomSheet: defineComponent({
      props: { open: Boolean, title: String, dismissible: { type: Boolean, default: true } },
      emits: ['update:open', 'after-leave'],
      setup: (props, { slots, emit }) => {
        useDismissOnBack(
          () => props.open,
          () => props.dismissible && emit('update:open', false),
        )
        watch(
          () => props.open,
          (open) => {
            if (!open) fading.finish = () => emit('after-leave')
          },
        )
        return () =>
          props.open
            ? h('div', { role: 'dialog', 'data-slot': 'content' }, [
                props.title,
                slots.default?.(),
                props.dismissible
                  ? h('button', { 'data-swipe': '', onClick: () => emit('update:open', false) })
                  : null,
              ])
            : null
      },
    }),
    Combobox,
    Dropdown: defineComponent({
      props: ['button', 'options'],
      setup: (props) => () =>
        h('div', [
          h('span', { 'data-trigger': '' }, props.button?.label ?? ''),
          ...(Array.isArray(props.options) ? props.options : []).flatMap(
            (item: {
              label?: string
              onClick?: () => void
              group?: string
              hideLabel?: boolean
              options?: { label: string; description?: string; onClick?: () => void }[]
            }) =>
              item.options
                ? [
                    item.hideLabel ? '' : h('p', item.group),
                    ...item.options.flatMap((option) => [
                      h('button', { onClick: () => option.onClick?.() }, option.label),
                      option.description ? h('small', option.description) : '',
                    ]),
                  ]
                : [h('button', { onClick: () => item.onClick?.() }, item.label)],
          ),
        ]),
    }),
    LoadingIndicator: passthrough,
    Radio: passthrough,
    RadioGroup: passthrough,
    Switch: defineComponent({
      props: ['modelValue'],
      emits: ['update:modelValue'],
      setup:
        (props, { attrs, emit }) =>
        () =>
          h('button', {
            role: 'switch',
            'aria-label': attrs['aria-label'],
            'aria-labelledby': attrs['aria-labelledby'],
            'aria-checked': String(!!props.modelValue),
            onClick: () => emit('update:modelValue', !props.modelValue),
          }),
    }),
    TabButtons: passthrough,
    TextInput: passthrough,
    Tooltip: passthrough,
    toast: {
      success: () => {},
      error: () => {},
      info: () => {},
      promise: (
        saving: Promise<unknown>,
        messages: { success: string | ((result: unknown) => Shown | Promise<Shown>) },
      ) => {
        void saving.then(async (result) =>
          toasts.push(
            typeof messages.success === 'function'
              ? await messages.success(result)
              : messages.success,
          ),
        )
      },
    },
  }
})
const asked = vi.hoisted(() => new Array<string>())
vi.mock('@/platform/feedback', async (original) => ({
  ...(await original<object>()),
  confirm: async ({ title }: { title: string }) => {
    asked.push(title)
    return true
  },
}))
vi.mock('reka-ui', async (original) => {
  const { defineComponent, h } = await import('vue')
  const passthrough = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return { ...(await original<object>()), DialogTitle: passthrough, DialogDescription: passthrough }
})

type Shown = string | { message: string; action: { label: string; onClick: () => void } }
const toasts = vi.hoisted(() => new Array<Shown>())

interface FakeQuery {
  data: unknown
  status: 'pending' | 'success'
  isFetching: boolean
  error: null
  refetch: () => Promise<unknown>
  cancel: () => void
}

const server = vi.hoisted(() => ({
  replies: new Map<string, unknown>(),
  arrival: () => Promise.resolve(),
  writes: new Array<{ to: string; input: Record<string, unknown> }>(),
}))
vi.mock('@/api', async (original) => {
  const { reactive, watch } = await import('vue')
  const key = (reference: { owner: string; publicName: string }) =>
    `${reference.owner}.${reference.publicName}`
  return {
    ...(await original<typeof import('@/api')>()),
    useQuery: (
      reference: { owner: string; publicName: string },
      input: unknown | (() => unknown),
    ) => {
      const state: FakeQuery = reactive<FakeQuery>({
        data: undefined,
        status: 'pending',
        isFetching: false,
        error: null,
        refetch: async () => {
          await server.arrival()
          state.data = server.replies.get(key(reference))
          state.status = 'success'
          return state.data
        },
        cancel: () => {},
      })
      watch(
        () => (typeof input === 'function' ? input() : input),
        (asked) => {
          if (asked !== false && server.replies.has(key(reference))) void state.refetch()
        },
        { immediate: true },
      )
      return state
    },
    useMutation: (reference: { owner: string; publicName: string }) => ({
      isPending: false,
      error: null,
      reset: () => {},
      cancel: () => {},
      run: async (input: Record<string, unknown>) => {
        server.writes.push({ to: key(reference), input })
        return 'evt-1'
      },
    }),
  }
})

const ME = 'me@example.com'
const draft: NewEventDraft = {
  title: 'Q4 planning',
  start: { date: '2026-11-19', time: '15:00' },
  participants: [
    { email: 'lena@example.com', name: 'Lena' },
    { email: ME, name: 'Me' },
  ],
}

let app: App | undefined
let screenWidth = 1024
const renderErrors = new Array<unknown>()
let pushed: MockInstance<Router['push']>
let replaced: MockInstance<Router['replace']>
let router: Router
let open: (draft: NewEventDraft) => Promise<CreatedEvent | undefined>
const page = document.createElement('div')

beforeEach(async () => {
  localStorage.clear()
  toasts.length = 0
  asked.length = 0
  server.writes.length = 0
  server.arrival = () => Promise.resolve()
  server.replies = new Map<string, unknown>([
    [
      'mail.account.get',
      { full_name: 'Me', accounts: [{ id: 'acc', _name: 'Me', is_personal: 1, in_calendar: 1 }] },
    ],
    ['meet.rooms.defaultInvite', { room: null, meeting_url: null }],
    ['mail.identities.list', [{ email: ME }]],
    ['mail.participantIdentities.list', [{ email: ME, _name: 'Me', default: 1 }]],
    [
      'calendar.calendars.list',
      [{ name: 'acc|cal-1', id: 'cal-1', account: 'acc', _name: 'Personal', may_write_all: 1 }],
    ],
  ])
  router = createRouter({
    history: screenWidth < 640 ? createWebHistory() : createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
  })
  await router.push('/mail/inbox/thread-1')
  pushed = vi.spyOn(router, 'push')
  replaced = vi.spyOn(router, 'replace')
  vi.resetModules()
  window.innerWidth = screenWidth
  renderErrors.length = 0
  const { useNewEventDialog, calendarDayjs } = await import('@/apps/calendar')
  app = createApp({
    setup() {
      open = useNewEventDialog()
      return () => [h('p', 'The mail'), h(RouterView)]
    },
  })
  app.provide('$dayjs', calendarDayjs)
  app.config.globalProperties.__ = format
  app.config.errorHandler = (error) => renderErrors.push(error)
  app.use(createPinia())
  app.use(router)
  document.body.append(page)
  app.mount(page)
})
afterEach(async () => {
  await router.push('/elsewhere')
  await settle()
  fading.finish()
  await settle()
  app?.unmount()
  page.remove()
  document.body.className = ''
})

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve))
    await nextTick()
  }
}
const opened = () =>
  vi.waitFor(
    () => {
      if (!form()) throw new Error('The form is not open')
    },
    { timeout: 5000 },
  )
const dialogs = () => [...document.querySelectorAll('[role="dialog"]')]
const form = () => dialogs().find((dialog) => dialog.querySelector('input[aria-label="Title"]'))
const titleField = () => form()?.querySelector<HTMLInputElement>('input[aria-label="Title"]')
const trigger = () => form()?.querySelector('[data-meet-picker]')?.textContent
const guestCount = () =>
  [...(form()?.querySelectorAll('h3') ?? [])]
    .find((heading) => heading.textContent === 'Guests')
    ?.nextElementSibling?.textContent?.trim()
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((candidate) => candidate.textContent === label)
const NEW_LINK = 'New for this event'
const options = () => [...document.querySelectorAll('[role="option"]')]
const newLink = () => options().find((option) => option.textContent?.includes(NEW_LINK))
const roomOptions = () =>
  options().filter(
    (option) =>
      !['New for this event', 'Create', 'No video call'].some((word) =>
        option.textContent?.includes(word),
      ),
  )
const switchNamed = (name: string) =>
  [...(form()?.querySelectorAll<HTMLElement>('[role="switch"]') ?? [])].find(
    (toggle) => toggle.getAttribute('aria-label') === name,
  )
const click = async (target: Element | null | undefined) => {
  if (!(target instanceof HTMLElement)) throw new Error('Nothing to click')
  target.click()
  await settle()
}
const loadingFrame = () => document.querySelector('[role="dialog"] [role="status"]')
const created = () => server.writes.filter((write) => write.to === 'calendar.events.create')
const roomUrl = (room: string) => `${window.location.origin}/meet/${room}`
const defaultInvite = (
  ...past: { room: string; title: string | null; meeting_url?: string }[]
) => ({
  room: 'team-meet-room',
  meeting_url: roomUrl('team-meet-room'),
  rooms: [{ room: 'team-meet-room', title: null }, ...past].map((room) => ({
    meeting_url: roomUrl(room.room),
    ...room,
  })),
})

describe("Calendar's new-event form opened over another area's page", () => {
  it('opens a prefilled event in place and sends its invites', async () => {
    void open(draft)
    await opened()

    expect(titleField()?.value).toBe('Q4 planning')
    expect(guestCount()).toBe('2')
    expect(page.textContent).toBe('The mail')
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
    expect(pushed).not.toHaveBeenCalled()
    expect(replaced).not.toHaveBeenCalled()

    expect(server.writes).toEqual([])
    await click(button('Send invites'))
    expect(created()).toHaveLength(1)
    const input = created()[0].input
    expect(input).toMatchObject({
      account: 'acc',
      calendar_ids: ['cal-1'],
      title: 'Q4 planning',
      start: '2026-11-19T15:00:00',
      duration: 'PT1H',
      send_scheduling_messages: true,
      draft: false,
    })
    expect(input.participants).toEqual([
      expect.objectContaining({ email: ME }),
      expect.objectContaining({ email: 'lena@example.com' }),
    ])
    expect(form()).toBeUndefined()
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
  })

  it('offers the saved event in Calendar, on its own day, from the toast', async () => {
    const closing = open(draft)
    await opened()
    await click(button('Send invites'))

    await expect(closing).resolves.toEqual({ id: 'evt-1', account: 'acc', date: '2026-11-19' })

    const [toast] = toasts
    expect(toast).toEqual({
      message: 'Event created',
      action: { label: 'View in Calendar', onClick: expect.any(Function) },
    })
    if (typeof toast === 'string') return
    toast.action.onClick()
    expect(pushed).toHaveBeenCalledWith({
      path: '/calendar/account/acc/2026/11/19',
      query: { event: 'evt-1' },
    })
  })

  it('starts with the default room and switches the call off and back to that room', async () => {
    server.replies.set('meet.rooms.defaultInvite', defaultInvite())
    void open(draft)
    await opened()
    const meetSwitch = () => switchNamed('Meet video call')

    expect(trigger()).toBe('meet/team-meet-room')
    expect(button('Join')).toBeUndefined()
    await click(meetSwitch())
    expect(form()?.textContent).not.toContain('meet/team-meet-room')
    expect(trigger()).toBeUndefined()

    await click(meetSwitch())
    expect(trigger()).toBe('meet/team-meet-room')
    expect(server.writes).toEqual([])
  })

  it('saves the default room on the event without asking Meet for a new one', async () => {
    server.replies.set('meet.rooms.defaultInvite', defaultInvite())
    void open(draft)
    await opened()

    await click(button('Send invites'))
    expect(server.writes.map((write) => write.to)).toEqual(['calendar.events.create'])
    expect(created()[0].input.links).toEqual([
      expect.objectContaining({ href: `${window.location.origin}/meet/team-meet-room` }),
    ])
  })

  it('gives the event a room of its own when the user picks a new room over the default', async () => {
    server.replies.set('meet.rooms.defaultInvite', defaultInvite())
    void open(draft)
    await opened()

    await click(button('meet/team-meet-room'))
    await click(newLink())
    expect(trigger()).toBe('New for this event')

    await click(button('Send invites'))
    expect(server.writes[0]).toEqual({
      to: 'meet.rooms.setDefaultInvite',
      input: { room: null },
    })
    expect(server.writes.map((write) => write.to)).toEqual([
      'meet.rooms.setDefaultInvite',
      'meet.rooms.createLink',
      'calendar.events.create',
    ])
    expect(JSON.stringify(server.writes[1].input)).not.toContain('team-meet-room')
  })

  it('searches owned or co-hosted rooms and remembers the one picked', async () => {
    server.replies.set('meet.rooms.defaultInvite', {
      ...defaultInvite({ room: 'sales-team', title: 'Sales team' }),
      room: null,
      meeting_url: null,
    })
    void open(draft)
    await opened()

    await click(switchNamed('Meet video call'))
    await click(button('New for this event'))
    const search = document.querySelector<HTMLInputElement>('input[placeholder="Search meets"]')!
    const searchFor = async (query: string) => {
      search.value = query
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    }
    await searchFor('Sales team')
    expect(roomOptions()).toHaveLength(1)
    expect(roomOptions()[0].textContent).toContain('meet/sales-team')
    await searchFor('meet/sales-team')
    expect(roomOptions()).toHaveLength(1)
    await searchFor('no such room')
    expect(roomOptions()).toHaveLength(0)
    expect(newLink()).toBeTruthy()
    await searchFor('meet/sales-team')
    await click(roomOptions()[0])
    expect(trigger()).toBe('meet/sales-team')

    await click(button('meet/sales-team'))
    const selected = document.querySelector('[role="option"][aria-selected="true"]')
    expect(selected?.textContent).toContain('Sales team')
    expect(selected?.querySelector('.lucide-check')).not.toBeNull()
    await click(button('meet/sales-team'))

    await click(button('Send invites'))
    expect(server.writes[0]).toEqual({
      to: 'meet.rooms.setDefaultInvite',
      input: { room: 'sales-team' },
    })
    expect(server.writes.map((write) => write.to)).toEqual([
      'meet.rooms.setDefaultInvite',
      'calendar.events.create',
    ])
    expect(created()[0].input.links).toEqual([
      expect.objectContaining({ href: roomUrl('sales-team') }),
    ])
  })

  it('sends nothing when it is closed untouched', async () => {
    const closed = vi.fn()
    void open(draft).then(closed)
    await opened()

    await click(form()?.querySelector('[data-dismiss]'))
    fading.finish()
    await settle()
    expect(form()).toBeUndefined()
    expect(closed).toHaveBeenCalled()
    expect(server.writes).toEqual([])
  })

  it('asks before throwing away a changed form, rather than keeping it as a draft unasked', async () => {
    void open(draft)
    await opened()
    const title = titleField()!
    title.value = 'Q4 planning, rescheduled'
    title.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()

    await click(form()?.querySelector('[data-dismiss]'))
    expect(asked).toEqual(['Discard changes?'])
    expect(form()).toBeUndefined()
    expect(server.writes).toEqual([])
  })

  it('shows the dialog at once, and the form in it once the account and its calendars have come', async () => {
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    server.arrival = () => arrived

    void open(draft)
    await vi.waitFor(() => expect(loadingFrame()).not.toBeNull(), { timeout: 5000 })
    expect(form()).toBeUndefined()

    arrive()
    await opened()
    expect(loadingFrame()).toBeNull()
    expect(titleField()?.value).toBe('Q4 planning')
    await click(button('Send invites'))
    expect(created()[0].input).toMatchObject({ account: 'acc', calendar_ids: ['cal-1'] })
  })

  it('closes on Back and leaves the reader on the mail, sending nothing', async () => {
    const closing = open(draft)
    await opened()

    history.back()
    await vi.waitFor(() => expect(form()).toBeUndefined())
    await expect(closing).resolves.toBeUndefined()
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
    expect(server.writes).toEqual([])
  })

  it('closes when the page it was asked from goes', async () => {
    const closing = open(draft)
    await opened()

    await router.push('/mail/inbox/thread-2')
    await settle()
    expect(form()).toBeUndefined()
    await expect(closing).resolves.toBeUndefined()
  })

  it('never shows once the reader has left the page while it loaded', async () => {
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    server.arrival = () => arrived

    let shownDialogs = 0
    const watcher = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes)
          if (node instanceof Element && node.matches('[role="dialog"]')) shownDialogs++
    })
    watcher.observe(document.body, { childList: true, subtree: true })

    const closing = open(draft)
    await router.push('/mail/inbox/thread-2')
    arrive()
    await expect(closing).resolves.toBeUndefined()
    await settle()
    watcher.disconnect()
    expect(shownDialogs).toBe(0)
  })

  it("keeps Calendar's styles on the page until the dialog has faded out", async () => {
    void open(draft)
    await opened()
    expect(document.body.classList).toContain('calendar-app')

    await click(form()?.querySelector('[data-dismiss]'))
    expect(form()).toBeUndefined()
    expect(document.body.classList).toContain('calendar-app')

    fading.finish()
    await settle()
    expect(document.body.classList).not.toContain('calendar-app')
  })
})

describe("Calendar's new-event form opened over another area's page, on a phone", () => {
  beforeAll(() => (screenWidth = 390))
  afterAll(() => (screenWidth = 1024))

  const pageTitle = () => document.querySelector<HTMLInputElement>('input[aria-label="Title"]')

  it('opens in a sheet over the mail, loading while the account and its calendars come', async () => {
    let arrive = () => {}
    const arrived = new Promise<void>((resolve) => (arrive = resolve))
    server.arrival = () => arrived

    void open(draft)
    await vi.waitFor(() => expect(document.querySelector('[role="status"]')).not.toBeNull(), {
      timeout: 5000,
    })
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
    expect(document.body.textContent).toContain('New event')
    expect(renderErrors).toEqual([])

    arrive()
    await vi.waitFor(() => expect(document.querySelector('[role="status"]')).toBeNull())
    expect(pageTitle()?.value).toBe('Q4 planning')
    expect(button('Send')).toBeDefined()
    expect(renderErrors).toEqual([])
  })

  it('swipes away untouched, sending nothing', async () => {
    const closing = open(draft)
    await vi.waitFor(() => expect(pageTitle()).not.toBeNull(), { timeout: 5000 })

    await click(document.querySelector('[data-swipe]'))
    await expect(closing).resolves.toBeUndefined()
    expect(pageTitle()).toBeNull()
    expect(server.writes).toEqual([])
    await vi.waitFor(() => expect(history.state).not.toHaveProperty('suiteOverlay'))
  })

  it('holds a changed form against a swipe', async () => {
    void open(draft)
    await vi.waitFor(() => expect(pageTitle()).not.toBeNull(), { timeout: 5000 })
    expect(document.querySelector('[data-swipe]')).not.toBeNull()

    pageTitle()!.value = 'Q4 planning, moved'
    pageTitle()!.dispatchEvent(new Event('input'))
    await settle()
    expect(document.querySelector('[data-swipe]')).toBeNull()
    expect(pageTitle()).not.toBeNull()
  })

  it('takes the keyboard down as a swipe starts, not when the sheet springs back', async () => {
    void open(draft)
    await vi.waitFor(() => expect(pageTitle()).not.toBeNull(), { timeout: 5000 })
    const sheet = document.querySelector<HTMLElement>('[data-slot="content"]')!
    pageTitle()!.focus()

    sheet.style.transform = 'translateY(0px)'
    await settle()
    expect(document.activeElement).toBe(pageTitle())

    sheet.style.transform = 'translateY(24px)'
    await settle()
    expect(document.activeElement).not.toBe(pageTitle())
  })

  it('goes back to the mail once sent, handing back the event made', async () => {
    const closing = open(draft)
    await vi.waitFor(() => expect(button('Send')).toBeDefined(), { timeout: 5000 })

    await click(button('Send'))
    await expect(closing).resolves.toEqual({ id: 'evt-1', account: 'acc', date: '2026-11-19' })
    expect(created()).toHaveLength(1)
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
  })

  it('asks before Back throws away a changed form, then goes back to the mail', async () => {
    const closing = open(draft)
    await vi.waitFor(() => expect(pageTitle()).not.toBeNull(), { timeout: 5000 })
    pageTitle()!.value = 'Q4 planning, moved'
    pageTitle()!.dispatchEvent(new Event('input'))
    await settle()

    router.back()
    await expect(closing).resolves.toBeUndefined()
    expect(asked).toEqual(['Discard changes?'])
    expect(router.currentRoute.value.fullPath).toBe('/mail/inbox/thread-1')
    expect(server.writes).toEqual([])
  })
})
