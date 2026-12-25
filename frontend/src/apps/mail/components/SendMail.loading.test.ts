import { expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'

import { closeComposeWindowFor, composeWindowDraft } from '@/apps/mail/composables/useComposeWindow'

import SendMail from './SendMail.vue'

vi.mock('frappe-ui', () => ({
  Button: { render: () => null },
  LoadingIndicator: { render: () => null },
  toast: {},
  usePortalTarget: () => ref(null),
}))
const editor = vi.hoisted(() => Promise.withResolvers<void>())
vi.mock('@/apps/mail/components/ComposeMailEditor.vue', async () => {
  await editor.promise
  return {
    default: {
      expose: ['mail'],
      data: () => ({ mail: { id: 'saved-draft' } }),
      render: () => null,
    },
  }
})

function openDraft(id: string) {
  const show = ref(true)
  const app = createApp({
    render: () =>
      h(SendMail, {
        modelValue: show.value,
        'onUpdate:modelValue': (open: boolean) => (show.value = open),
        mailDetails: { id },
      }),
  })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(document.createElement('div'))
  return { app, show }
}

it('closes for a draft trashed while the editor loads, and follows the editor once it has', async () => {
  const first = openDraft('draft-1')
  closeComposeWindowFor(['another-draft'])
  expect(first.show.value).toBe(true)
  closeComposeWindowFor(['draft-1'])
  expect(first.show.value).toBe(false)
  first.app.unmount()

  const second = openDraft('draft-2')
  expect(composeWindowDraft()).toBe('draft-2')
  editor.resolve()
  await vi.waitFor(() => expect(composeWindowDraft()).toBe('saved-draft'))
  second.app.unmount()
})
