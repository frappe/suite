import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import ExportSettings from './ExportSettings.vue'

type Tab = { label: string; value: string }
vi.mock('frappe-ui', () => ({
  TabButtons: defineComponent(
    (props: { options?: Tab[] }, { emit }) =>
      () =>
        props.options?.map((tab) =>
          h('button', { onClick: () => emit('update:modelValue', tab.value) }, tab.label),
        ),
    { props: ['options'], emits: ['update:modelValue'] },
  ),
}))
vi.mock('@/apps/mail', async () => {
  const { h } = await import('vue')
  const form = (name: string) => ({ render: () => h('form', { 'data-form': name }) })
  return { MailExport: form('mail'), ContactsExport: form('contacts') }
})
vi.mock('@/apps/calendar', async () => {
  const { h } = await import('vue')
  return { CalendarExport: { render: () => h('form', { 'data-form': 'calendar' }) } }
})

let app: ReturnType<typeof createApp>
afterEach(() => app.unmount())

it('shows one export form at a time: mail first, then the kind whose tab is picked', async () => {
  window.__ = (text: string) => text
  const root = document.createElement('div')
  app = createApp(ExportSettings)
  app.mount(root)
  const shown = () =>
    Array.from(root.querySelectorAll<HTMLElement>('form'), (found) => found.dataset.form)
  const tabs = Array.from(root.querySelectorAll('button'))

  expect(tabs.map((tab) => tab.textContent)).toEqual(['Mail', 'Contacts', 'Calendar'])
  expect(shown()).toEqual(['mail'])
  for (const kind of ['calendar', 'contacts']) {
    const tab = tabs.find((entry) => entry.textContent?.toLowerCase() === kind)
    requireTestElement(tab, HTMLButtonElement).click()
    await nextTick()
    expect(shown()).toEqual([kind])
  }
})
