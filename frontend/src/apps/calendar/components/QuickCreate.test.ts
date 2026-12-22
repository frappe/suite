import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref, type App } from 'vue'

import { calendarDayjs } from '@/apps/calendar'
import EventPopover from '@/apps/calendar/components/EventPopover.vue'
import QuickCreate from '@/apps/calendar/components/QuickCreate.vue'
import type { QuickSlot } from '@/apps/calendar/composables/useQuickCreate'
import { userStore } from '@/apps/calendar/stores/user'
import { format } from '@/platform/translation/format'

const toasts = vi.hoisted(() => new Array<{ message: string; action?: { label: string } }>())
vi.mock('frappe-ui', async (original) => {
  const { defineComponent, h } = await import('vue')
  const stub = defineComponent({ setup: () => () => h('div') })
  const shown = (message: string, options?: { action?: { label: string } }) =>
    toasts.push({ message, action: options?.action })
  return {
    ...(await original<object>()),
    setConfig: () => {},
    Switch: stub,
    TabButtons: stub,
    TimePicker: stub,
    DatePicker: stub,
    Select: stub,
    LoadingIndicator: stub,
    Combobox: stub,
    toast: Object.assign(shown, { success: shown, error: shown, promise: () => {} }),
  }
})

const server = vi.hoisted(() => ({
  replies: new Map<string, unknown>(),
  writes: new Array<{ to: string; input: Record<string, unknown> }>(),
}))
vi.mock('@/api', async (original) => {
  const { getCurrentScope, onScopeDispose, reactive, watch } = await import('vue')
  const key = (reference: { owner: string; publicName: string }) =>
    `${reference.owner}.${reference.publicName}`
  return {
    ...(await original<typeof import('@/api')>()),
    useQuery: (
      reference: { owner: string; publicName: string },
      input: unknown | (() => unknown),
    ) => {
      const state: { data: unknown; status: string; refetch: () => Promise<unknown> } = reactive({
        data: undefined,
        status: 'pending',
        isFetching: false,
        error: null,
        refetch: async () => {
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
    useMutation: (reference: { owner: string; publicName: string }) => {
      let gone = false
      if (getCurrentScope()) onScopeDispose(() => (gone = true))
      return {
        isPending: false,
        error: null,
        reset: () => {},
        cancel: () => {},
        run: async (input: Record<string, unknown>) => {
          await new Promise((resolve) => setTimeout(resolve))
          if (gone) throw new DOMException('Aborted', 'AbortError')
          server.writes.push({ to: key(reference), input })
          return 'evt-1'
        },
      }
    },
  }
})

const ME = 'me@example.com'
let app: App | undefined
const page = document.createElement('div')
const outside = document.createElement('button')
const cell = document.createElement('div')

beforeEach(() => {
  toasts.length = 0
  server.writes.length = 0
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
  const slot = ref<QuickSlot | null>({
    date: '2026-12-16',
    endDate: '2026-12-16',
    startTime: '10:00',
    endTime: '11:00',
    isAllDay: false,
    kind: 'event',
    title: '',
    calendar: 'acc|cal-1',
  })
  const quick = ref<InstanceType<typeof QuickCreate>>()
  const close = () => (slot.value = null)
  app = createApp(
    defineComponent({
      setup: () => () =>
        h(
          EventPopover,
          {
            open: !!slot.value,
            anchor: cell,
            side: 'left',
            onOutside: () => quick.value?.keepAsDraft(),
            onClose: close,
          },
          () =>
            slot.value &&
            h(QuickCreate, {
              ref: quick,
              modelValue: slot.value,
              'onUpdate:modelValue': (value: QuickSlot) => (slot.value = value),
              onClose: close,
            }),
        ),
    }),
  )
  app.provide('$dayjs', calendarDayjs)
  app.config.globalProperties.__ = format
  const pinia = createPinia()
  app.use(pinia)
  setActivePinia(pinia)
  userStore().resolveAccount([{ id: 'acc', _name: 'Me', is_personal: 1, in_calendar: 1 }], 'acc')
  document.body.append(cell, outside, page)
  app.mount(page)
})
afterEach(() => {
  app?.unmount()
  page.remove()
  outside.remove()
  cell.remove()
})

const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setTimeout(resolve))
    await nextTick()
  }
}
const titleField = () =>
  vi.waitFor(() => {
    const field = document.querySelector<HTMLInputElement>('input[aria-label="Title"]')
    if (!field) throw new Error('The popover is not open')
    return field
  })
const type = async (text: string) => {
  const field = await titleField()
  field.value = text
  field.dispatchEvent(new Event('input'))
  await settle()
}
const press = async (target: Element) => {
  target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
}
const created = () => server.writes.filter((write) => write.to === 'calendar.events.create')

describe('Quick create', () => {
  it('keeps a typed event as a draft, inviting no one, when the user clicks away', async () => {
    await settle()
    await type('Design sync')
    await press(outside)

    expect(document.querySelector('input[aria-label="Title"]')).toBeNull()
    expect(created()).toHaveLength(1)
    expect(created()[0].input).toMatchObject({
      draft: true,
      send_scheduling_messages: false,
      title: 'Design sync',
    })
    expect(toasts).toContainEqual({
      message: 'Draft saved',
      action: expect.objectContaining({ label: 'Discard' }),
    })
  })

  it('saves nothing when the user clicks away before typing', async () => {
    await settle()
    await titleField()
    await press(outside)

    expect(created()).toHaveLength(0)
  })

  it('throws a typed event away on Escape', async () => {
    await settle()
    await type('Design sync')
    const field = await titleField()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()

    expect(document.body.textContent).not.toContain('Design sync')
    expect(created()).toHaveLength(0)
  })
})
