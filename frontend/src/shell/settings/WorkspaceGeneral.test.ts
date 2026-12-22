import { toast } from 'frappe-ui'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, type Slots } from 'vue'

import { translationPlugin } from '@/platform/translation'
import { firstDayOfWeek } from '@/platform/workspace'

import WorkspaceGeneral from './WorkspaceGeneral.vue'

const server = vi.hoisted(() => {
  window.suite_workspace_name = 'Northwind'
  window.suite_workspace_logo = '/files/northwind.png'
  window.suite_allow_public_links = true
  const writes: unknown[] = []
  const state = { writes, fails: false }
  globalThis.fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(url), 'http://suite.test').pathname
    if (path === '/api/suite/site' && init.method === 'PATCH') {
      const body = JSON.parse(String(init.body))
      state.writes.push(body)
      if (state.fails)
        return new Response(JSON.stringify({ errors: [{ message: 'Not allowed' }] }), {
          status: 403,
        })
      return new Response(
        JSON.stringify({
          data: {
            is_onboarded: true,
            can_onboard: true,
            workspace_name: 'Northwind',
            workspace_logo: '/files/northwind.png',
            allow_public_links: true,
            first_day_of_the_week: 'Sunday',
            ...body,
          },
        }),
      )
    }
    throw new Error(`Unexpected request: ${init.method ?? 'GET'} ${path}`)
  }
  return state
})

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/components/Switch')),
  SettingsRow: {
    props: ['title', 'description'],
    setup:
      (props: { title: string }, { slots }: { slots: Slots }) =>
      () =>
        h('div', [props.title, slots.default?.()]),
  },
  Select: {
    props: ['modelValue', 'options'],
    emits: ['update:modelValue'],
    setup:
      (
        props: { modelValue: string; options: { label: string; value: string }[] },
        { emit }: { emit: (event: 'update:modelValue', value: string) => void },
      ) =>
      () =>
        h(
          'select',
          {
            value: props.modelValue,
            onChange: (event: Event) => {
              if (event.target instanceof HTMLSelectElement)
                emit('update:modelValue', event.target.value)
            },
          },
          props.options.map((option) => h('option', { value: option.value }, option.label)),
        ),
  },
  toast: { success: vi.fn(), error: vi.fn() },
  FileUploader: {
    setup:
      (_: unknown, { slots }: { slots: Slots }) =>
      () =>
        slots.default?.({ openFileSelector: () => {} }),
  },
}))

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  server.writes.length = 0
  server.fails = false
})

function mount() {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({ render: () => h(WorkspaceGeneral) })
  app.use(translationPlugin)
  app.mount(root)
  unmount = () => {
    app.unmount()
    root.remove()
  }
  return root
}

it('removes the workspace logo with the × and saves the change', async () => {
  const root = mount()

  expect(root.querySelector('img')?.getAttribute('src')).toBe('/files/northwind.png')
  root.querySelector<HTMLButtonElement>('button[aria-label="Remove logo"]')!.click()

  await vi.waitFor(() =>
    expect(server.writes).toEqual([{ workspace_name: 'Northwind', workspace_logo: '' }]),
  )
  expect(root.querySelector('img')).toBeNull()
  expect(root.querySelector('button[aria-label="Upload logo"]')).not.toBeNull()
})

it('turns public links off and back on, and keeps the switch where it was when saving fails', async () => {
  const root = mount()
  const toggle = () =>
    root.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Allow public links"]')!
  expect(toggle().getAttribute('aria-checked')).toBe('true')

  toggle().click()
  await vi.waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('false'))
  expect(server.writes).toEqual([{ allow_public_links: false }])
  expect(toast.success).toHaveBeenLastCalledWith('Public links turned off')

  server.fails = true
  toggle().click()
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not change public links'))
  expect(toggle().getAttribute('aria-checked')).toBe('false')

  server.fails = false
  toggle().click()
  await vi.waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'))
  expect(server.writes.at(-1)).toEqual({ allow_public_links: true })
})

it('saves the first day of the week for the whole workspace', async () => {
  const root = mount()
  const select = root.querySelector('select')!
  expect(select.value).toBe('Sunday')

  select.value = 'Monday'
  select.dispatchEvent(new Event('change'))

  await vi.waitFor(() => expect(firstDayOfWeek.value).toBe('Monday'))
  expect(server.writes).toEqual([{ first_day_of_the_week: 'Monday' }])
})
