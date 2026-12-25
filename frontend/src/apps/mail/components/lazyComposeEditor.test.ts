import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const editor = vi.hoisted(() => ({ loads: 0 }))
vi.mock('@/apps/mail/components/ComposeMailEditor.vue', () => ({
  get default() {
    editor.loads += 1
    return { render: () => 'editor' }
  },
}))

let runIdleWork: () => void
beforeEach(() => {
  vi.resetModules()
  editor.loads = 0
  runIdleWork = () => {}
  vi.stubGlobal('requestIdleCallback', (work: () => void) => (runIdleWork = work))
})
afterEach(() => vi.unstubAllGlobals())

async function warm() {
  const { warmComposeEditor } = await import('./lazyComposeEditor')
  warmComposeEditor()
  await vi.dynamicImportSettled()
}

it('has the editor ready before a reader first writes, once the page is idle', async () => {
  await warm()
  expect(editor.loads).toBe(0)

  runIdleWork()
  await vi.waitFor(() => expect(editor.loads).toBe(1))
})

it('leaves the editor unfetched in data-saver mode', async () => {
  vi.stubGlobal('navigator', { connection: { saveData: true } })
  await warm()
  runIdleWork()
  await vi.dynamicImportSettled()
  expect(editor.loads).toBe(0)
})
