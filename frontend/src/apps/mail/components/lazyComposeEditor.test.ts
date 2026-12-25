import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const editor = vi.hoisted(() => ({ loads: 0, phoneLoads: 0 }))
vi.mock('@/apps/mail/components/ComposeMailEditor.vue', () => ({
  get default() {
    editor.loads += 1
    return { render: () => 'editor' }
  },
}))
vi.mock('@/apps/mail/components/mobile/QuickReply.vue', () => {
  editor.phoneLoads += 1
  return { default: { render: () => 'quick reply' } }
})

let runIdleWork: () => void
beforeEach(() => {
  vi.resetModules()
  editor.loads = 0
  editor.phoneLoads = 0
  runIdleWork = () => {}
  vi.stubGlobal('requestIdleCallback', (work: () => void) => (runIdleWork = work))
})
afterEach(() => vi.unstubAllGlobals())

async function warm(isPhone = false) {
  const { warmReplyEditor } = await import('./lazyComposeEditor')
  warmReplyEditor(ref(isPhone))
  await vi.dynamicImportSettled()
}

it('has the editor ready before a reader first writes, once the page is idle', async () => {
  await warm()
  expect(editor.loads).toBe(0)

  runIdleWork()
  await vi.waitFor(() => expect(editor.loads).toBe(1))
  expect(editor.phoneLoads).toBe(0)
})

it('readies the quick reply on a phone, and leaves the desktop editor unfetched', async () => {
  await warm(true)
  runIdleWork()
  await vi.waitFor(() => expect(editor.phoneLoads).toBe(1))
  expect(editor.loads).toBe(0)
})

it('leaves the editor unfetched in data-saver mode', async () => {
  vi.stubGlobal('navigator', { connection: { saveData: true } })
  await warm()
  runIdleWork()
  await vi.dynamicImportSettled()
  expect(editor.loads).toBe(0)
})
