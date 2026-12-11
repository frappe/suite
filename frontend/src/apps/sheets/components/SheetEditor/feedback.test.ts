import { toast } from 'frappe-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import { useFailureToasts } from './feedback'

vi.mock('frappe-ui', () => ({ toast: { error: vi.fn() } }))

function rejected(reason: unknown) {
  window.dispatchEvent(
    Object.assign(new Event('unhandledrejection'), { reason, promise: Promise.resolve() }),
  )
}

function editor(isQuiet = () => false) {
  const Broken = defineComponent({
    emits: ['go'],
    setup:
      (_, { emit }) =>
      () =>
        h('button', { onClick: () => emit('go') }),
  })
  const app = createApp(
    defineComponent({
      setup() {
        useFailureToasts(isQuiet)
        return () =>
          h(Broken, {
            onGo: async () => {
              throw new Error('IronCalc is not running')
            },
          })
      },
    }),
  )
  app.config.errorHandler = () => {}
  const root = document.createElement('div')
  app.mount(root)
  return { click: () => root.querySelector('button')!.click(), unmount: () => app.unmount() }
}

describe('Sheets: an action that fails anywhere in the editor', () => {
  beforeEach(() => vi.clearAllMocks())

  it('says why, when a menu or shortcut action rejects with nobody catching it', () => {
    const wrapper = editor()
    rejected(new Error('Sort failed: no data'))
    expect(toast.error).toHaveBeenCalledWith('Something went wrong', {
      id: 'sheets-failure',
      description: 'Sort failed: no data',
    })
    wrapper.unmount()
  })

  it('says why, when a dialog or menu inside the editor throws', async () => {
    const wrapper = editor()
    wrapper.click()
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Something went wrong', {
        id: 'sheets-failure',
        description: 'IronCalc is not running',
      }),
    )
    wrapper.unmount()
  })

  it('stays quiet for cancelled requests, while the editor shows its own error, and once closed', () => {
    const wrapper = editor()
    rejected(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    wrapper.unmount()
    rejected(new Error('after close'))
    const failed = editor(() => true)
    rejected(new Error('engine crashed'))
    failed.unmount()
    expect(toast.error).not.toHaveBeenCalled()
  })
})
