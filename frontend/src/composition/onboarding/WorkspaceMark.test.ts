import { expect, it } from 'vitest'
import { createApp, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import WorkspaceMark from './WorkspaceMark.vue'

it('shows the workspace initial when its logo does not load', async () => {
  const page = document.createElement('div')
  const app = createApp(WorkspaceMark, { name: 'Frappe', logo: '/files/gone.png' })
  app.use(translationPlugin).mount(page)

  page.querySelector('img')!.dispatchEvent(new Event('error'))
  await nextTick()

  expect(page.querySelector('img')).toBeNull()
  expect(page.textContent?.trim()).toBe('F')
  app.unmount()
})
