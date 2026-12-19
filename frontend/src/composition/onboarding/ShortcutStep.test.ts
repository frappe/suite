import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ShortcutStep from './ShortcutStep.vue'

vi.mock('frappe-ui', () => ({ useKeyboardShortcut: vi.fn() }))
vi.mock('./PracticePalette.vue', () => ({ default: { render: () => null } }))

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
})

it('does not promise the search key works from anywhere, as it adds a link on the sheet grid', () => {
  const element = document.createElement('div')
  document.body.append(element)
  app = createApp(ShortcutStep, { learned: true }).use(translationPlugin)
  app.mount(element)
  const text = element.textContent ?? ''
  expect(text).toContain('to search Suite')
  expect(text).not.toContain('from anywhere')
  expect(text).toContain('it adds a link instead')
})
