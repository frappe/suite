import { beforeEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import VacationResponseSettings from './VacationResponseSettings.vue'

const saved = vi.hoisted<{ value: Record<string, unknown> | null }>(() => ({ value: null }))
const run = vi.hoisted(() => vi.fn())
const reported = vi.hoisted(() => vi.fn())
const failureToast = vi.hoisted(() => vi.fn())

vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  const passthrough = defineComponent({
    setup:
      (_props, { slots }) =>
      () =>
        h('div', slots.default?.()),
  })
  return {
    Button: passthrough,
    FormLabel: passthrough,
    ErrorMessage: defineComponent({
      props: { message: { type: String, default: undefined } },
      setup(props) {
        return () => props.message && h('p', { role: 'alert' }, props.message)
      },
    }),
    SettingsBody: passthrough,
    SettingsHeader: passthrough,
    SettingsRow: passthrough,
    Switch: defineComponent({
      emits: ['update:modelValue'],
      setup:
        (_props, { emit }) =>
        () =>
          h('button', { 'data-switch': '', onClick: () => emit('update:modelValue', true) }),
    }),
    FormControl: defineComponent({
      inheritAttrs: false,
      emits: ['update:modelValue'],
      setup(_props, { attrs, emit }) {
        return () =>
          h('input', {
            'data-label': attrs.label,
            value: attrs.modelValue,
            disabled: attrs.disabled,
            onInput: (event: Event) =>
              emit('update:modelValue', requireTestElement(event.target, HTMLInputElement).value),
          })
      },
    }),
  }
})
vi.mock('@/api', async () => {
  const { fakeMutation } = await import('@/platform/testing/mutations')
  return {
    api: { mail: { vacation: { get: {}, update: {} } } },
    useQuery: () => ({ data: saved.value }),
    useMutation: (_reference: unknown, options?: { silent?: boolean }) =>
      fakeMutation(run, failureToast, options),
  }
})
vi.mock('@/platform/feedback', () => ({
  failureLine: (error: Error | null) => error?.message,
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ user: { value: { timeZone: 'Asia/Kolkata' } } }),
}))
vi.mock('@/apps/mail/stores/user', () => ({
  userStore: () => ({ accountId: 'account', sieveScripts: { refetch: vi.fn() } }),
}))
vi.mock('@/apps/mail/utils', () => ({ raiseToast: vi.fn() }))
vi.mock('@/apps/mail/utils/composables', () => ({
  useScreenSize: () => ({ isMobile: { value: false } }),
}))
vi.mock('@/apps/mail/components/Controls/MailRichTextField.vue', () => ({
  default: defineComponent({
    props: { disabled: Boolean },
    setup: (props) => () => h('div', { 'data-message': '', 'data-disabled': props.disabled }),
  }),
}))

function shown(message: string, named: unknown[] = []) {
  return message.replace(/\{(\d+)\}/g, (_, index) => String(named[Number(index)]))
}

const LONG_AGO = { from: '2020-06-01T09:00:00Z', to: '2020-06-14T09:00:00Z' }
const AHEAD = { from: '2099-06-01T09:00:00Z', to: '2099-06-14T09:00:00Z' }

const mount = async (
  enabled: 0 | 1,
  dates: { from: string; to: string },
  words: { subject?: string; html_body?: string } = {},
) => {
  saved.value = {
    enabled,
    from_date: dates.from,
    to_date: dates.to,
    subject: 'Away on a trip',
    html_body: '<p>Back soon</p>',
    ...words,
  }
  const root = document.createElement('div')
  const app = createApp(VacationResponseSettings)
  app.config.globalProperties.__ = shown
  app.config.errorHandler = reported
  app.mount(root)
  await nextTick()
  function field(label: string) {
    return root.querySelector<HTMLInputElement>(`[data-label="${label}"]`)
  }

  async function turnOn() {
    root.querySelector<HTMLElement>('[data-switch]')!.click()
    await nextTick()
  }

  return { root, field, turnOn }
}

beforeEach(() => {
  window.__ = shown
  run.mockReset()
  reported.mockReset()
  failureToast.mockReset()
})

it('starts from no dates once an absence is off and over, keeping its words', async () => {
  const { field, turnOn } = await mount(0, LONG_AGO)
  await turnOn()
  expect(field('Starts')!.value).toBe('')
  expect(field('Ends')!.value).toBe('')
  expect(field('Subject')!.value).toBe('Away on a trip')
})

it('keeps the dates while the responder is on, over or not', async () => {
  const { field } = await mount(1, LONG_AGO)
  expect(field('Ends')!.value).toContain('2020-06')
})

it('disables the reply fields while off and saves the same dates when turned back on', async () => {
  const { root, field, turnOn } = await mount(0, AHEAD)
  function message() {
    return requireTestElement(root.querySelector('[data-message]'), HTMLElement)
  }

  expect(field('Starts')!.disabled).toBe(true)
  expect(field('Ends')!.disabled).toBe(true)
  expect(field('Subject')!.disabled).toBe(true)
  expect(message().dataset.disabled).toBe('true')

  await turnOn()
  expect(field('Starts')!.disabled).toBe(false)
  expect(field('Ends')!.disabled).toBe(false)
  expect(field('Subject')!.disabled).toBe(false)
  expect(message().dataset.disabled).toBe('false')

  root.querySelector<HTMLElement>('[label="Save"]')!.click()
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({ enabled: true, from_date: AHEAD.from, to_date: AHEAD.to }),
  )
})
it('hands a refused save to the app, where failed saves are reported', async () => {
  const refusal = new Error('The dates are the wrong way round')
  run.mockRejectedValue(refusal)
  const { root } = await mount(1, AHEAD)
  root.querySelector<HTMLElement>('[label="Save"]')!.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(reported.mock.calls[0]?.[0]).toBe(refusal)
})
it('says why a save was refused on the form, in place of a toast', async () => {
  run.mockRejectedValue(new Error('The dates are the wrong way round'))
  const { root, turnOn } = await mount(0, AHEAD)
  await turnOn()
  root.querySelector<HTMLElement>('[label="Save"]')!.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(root.querySelector('[role="alert"]')?.textContent).toBe(
    'The dates are the wrong way round',
  )
  expect(failureToast).not.toHaveBeenCalled()
})
it('saves a picked time as UTC, and a date left alone as it was read', async () => {
  const { root, field } = await mount(1, AHEAD)
  const starts = requireTestElement(field('Starts'), HTMLInputElement)
  starts.value = '2099-07-01 09:00:00'
  starts.dispatchEvent(new Event('input'))
  await nextTick()
  root.querySelector<HTMLElement>('[label="Save"]')!.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(run).toHaveBeenCalledWith(
    expect.objectContaining({ from_date: '2099-07-01T03:30:00Z', to_date: AHEAD.to }),
  )
})
it('reads a saved time to the minute, as the picker hands times back', async () => {
  const { field } = await mount(1, { from: '2099-06-01T09:00:45Z', to: AHEAD.to })
  expect(field('Starts')!.value).toBe('2099-06-01 14:30:00')
})
it('keeps Save off while a reply turned on has nothing to say', async () => {
  const { root, turnOn } = await mount(0, AHEAD, { html_body: '<p> </p>' })
  await turnOn()
  expect(root.querySelector('[label="Save"]')?.getAttribute('disabled')).toBe('true')
})
it('sends the reply as Out of office when its subject is left empty', async () => {
  const { root, field } = await mount(1, AHEAD, { subject: '' })
  const starts = requireTestElement(field('Starts'), HTMLInputElement)
  starts.value = '2099-07-01 09:00:00'
  starts.dispatchEvent(new Event('input'))
  await nextTick()
  root.querySelector<HTMLElement>('[label="Save"]')!.click()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(run).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Out of office' }))
})
