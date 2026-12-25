import { expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'

import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'

import SendMail from './SendMail.vue'

vi.mock('frappe-ui', () => ({
  Button: { render: () => null },
  toast: {},
  usePortalTarget: () => ref(null),
}))
vi.mock('@/apps/mail/components/lazyComposeEditor', () => ({
  LazyComposeMailEditor: { render: () => null },
}))

it('closes for a draft trashed before the editor has loaded', () => {
  const show = ref(true)
  const app = createApp({
    render: () =>
      h(SendMail, {
        modelValue: show.value,
        'onUpdate:modelValue': (open: boolean) => (show.value = open),
        mailDetails: { id: 'draft-1' },
      }),
  })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(document.createElement('div'))

  closeComposeWindowFor(['another-draft'])
  expect(show.value).toBe(true)
  closeComposeWindowFor(['draft-1'])
  expect(show.value).toBe(false)
  app.unmount()
})
