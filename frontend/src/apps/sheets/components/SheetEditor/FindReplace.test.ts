import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import { MAX_FIND_RESULTS } from '../../core/limits'
import FindReplace from './FindReplace.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
}))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

function mountPanel(extra: Record<string, unknown> = {}) {
  const active = ref('Sheet1')
  const refused = ref<{ cells: { sheet: string; row: number; col: number }[] } | null>(null)
  const cells = {
    Sheet1: { A1: 'apple from first tab' },
    Sheet2: { A1: 'second tab must survive', B2: 'apple from second tab' },
  } satisfies Record<string, Record<string, string>>
  const edits: Array<{
    sheet: string
    before: Record<string, string>
    after: Record<string, string>
  }> = []
  let delaySearch: Promise<void> | undefined
  let delayRead: Promise<void> | undefined
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(FindReplace, {
        sheet: active.value,
        refused: refused.value,
        find: async (query: string, sheet = active.value, { all = false } = {}) => {
          const found = Object.entries(cells[sheet]!)
            .filter(([, input]) => input.toLowerCase().includes(query.toLowerCase()))
            .map(([id, input]) => ({ id, input }))
          await delaySearch
          return all ? found : found.slice(0, MAX_FIND_RESULTS)
        },
        read: async (ids: string[], sheet: string) => {
          await delayRead
          return Object.fromEntries(ids.map((id) => [id, cells[sheet]![id] ?? '']))
        },
        write: (
          before: Record<string, string>,
          after: Record<string, string>,
          sheet = active.value,
        ) => {
          edits.push({ sheet, before, after })
          Object.assign(cells[sheet]!, after)
        },
        ...extra,
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  async function type(placeholder: string, text: string) {
    const input = root.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
  }
  function click(label: string) {
    const button = [...root.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === label,
    )
    expect(button).toBeDefined()
    button!.click()
  }
  return {
    root,
    active,
    refused,
    cells,
    edits,
    type,
    click,
    delaySearch: (wait: Promise<void>) => {
      delaySearch = wait
    },
    delayRead: (wait: Promise<void>) => {
      delayRead = wait
    },
  }
}

describe('Find and replace across tabs', () => {
  it('replaces only matches on the newly selected tab and records its inputs for undo', async () => {
    const panel = mountPanel()
    await panel.type('Find', 'apple')
    await panel.type('Replace with', 'pear')
    await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
    panel.active.value = 'Sheet2'
    await nextTick()
    await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
    panel.click('Replace')
    await vi.waitFor(() => expect(panel.edits).toHaveLength(1))
    expect(panel.cells.Sheet1).toEqual({ A1: 'apple from first tab' })
    expect(panel.cells.Sheet2).toEqual({
      A1: 'second tab must survive',
      B2: 'pear from second tab',
    })
    const edit = panel.edits[0]!
    expect(edit.sheet).toBe('Sheet2')
    expect(edit.before).toEqual({ B2: 'apple from second tab' })
  })

  it('reads current cell text for replacement and the undo value after an intervening edit', async () => {
    const panel = mountPanel()
    await panel.type('Find', 'apple')
    await panel.type('Replace with', 'pear')
    await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
    panel.cells.Sheet1!.A1 = 'fresh APPLE text'
    panel.click('Replace')
    await vi.waitFor(() => expect(panel.edits).toHaveLength(1))
    expect(panel.cells.Sheet1!.A1).toBe('fresh pear text')
    expect(panel.edits[0]!.before).toEqual({ A1: 'fresh APPLE text' })
  })

  it.each(['Replace', 'Replace all'])(
    'discards an in-flight %s when its sheet changes',
    async (action) => {
      const panel = mountPanel()
      await panel.type('Find', 'apple')
      await panel.type('Replace with', 'pear')
      await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
      let release = () => {}
      const wait = new Promise<void>((resolve) => {
        release = resolve
      })
      panel.delaySearch(wait)
      panel.delayRead(wait)
      panel.click(action)
      panel.active.value = 'Sheet2'
      await nextTick()
      release()
      await new Promise((resolve) => setTimeout(resolve, 0))
      await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
      expect(panel.edits).toEqual([])
      expect(panel.cells.Sheet1!.A1).toBe('apple from first tab')
      expect(panel.cells.Sheet2!.A1).toBe('second tab must survive')
    },
  )

  it('ignores results from the old tab when the new tab has no matches', async () => {
    const panel = mountPanel()
    panel.cells.Sheet2!.B2 = 'unrelated text'
    let release = () => {}
    panel.delaySearch(
      new Promise<void>((resolve) => {
        release = resolve
      }),
    )
    await panel.type('Find', 'apple')
    panel.active.value = 'Sheet2'
    await nextTick()
    release()
    await vi.waitFor(() => expect(panel.root.textContent).toContain('No matches'))
    panel.click('Replace')
    expect(panel.edits).toEqual([])
    expect(panel.cells.Sheet2).toEqual({ A1: 'second tab must survive', B2: 'unrelated text' })
  })
})

describe('Replace all on a big sheet', () => {
  it('replaces every match past the Find limit and shows the real count', async () => {
    const panel = mountPanel()
    const total = MAX_FIND_RESULTS + 1
    Object.assign(
      panel.cells.Sheet1,
      Object.fromEntries(Array.from({ length: total }, (_, i) => [`A${i + 2}`, 'North'])),
    )
    await panel.type('Find', 'North')
    await panel.type('Replace with', 'Nord')
    await vi.waitFor(() => expect(panel.root.textContent).toContain(`1 of ${MAX_FIND_RESULTS}`))
    panel.click('Replace all')
    await vi.waitFor(() => expect(panel.edits).toHaveLength(1))
    expect(Object.keys(panel.edits[0]!.after)).toHaveLength(total)
    expect(Object.values(panel.cells.Sheet1).filter((text) => text === 'North')).toEqual([])
    await vi.waitFor(() => expect(panel.root.textContent).toContain(`Replaced ${total} cell(s)`))
  })
})

describe('Find for someone who cannot edit', () => {
  const controls = (root: HTMLElement) => ({
    title: root.querySelector('.fr-title')?.textContent?.trim(),
    inputs: [...root.querySelectorAll('input')].map((input) => input.placeholder),
    buttons: [...root.querySelectorAll('button')].flatMap((button) =>
      button.textContent?.trim() ? [button.textContent.trim()] : [],
    ),
  })

  it('shows only Find, with no replace field or Replace buttons', () => {
    const panel = mountPanel({ canReplace: false })
    expect(controls(panel.root)).toEqual({
      title: 'Find',
      inputs: ['Find'],
      buttons: ['Find next'],
    })
  })

  it("keeps an editor's replace field and buttons", () => {
    const panel = mountPanel()
    expect(controls(panel.root)).toEqual({
      title: 'Find & Replace',
      inputs: ['Find', 'Replace with'],
      buttons: ['Find next', 'Replace', 'Replace all'],
    })
  })
})

describe('Replace all that the sync refuses', () => {
  async function replacedAll() {
    const panel = mountPanel()
    await panel.type('Find', 'apple')
    await panel.type('Replace with', 'pear')
    await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
    panel.click('Replace all')
    await vi.waitFor(() => expect(panel.root.textContent).toContain('Replaced 1 cell(s)'))
    return panel
  }

  it('no longer says it replaced the cells', async () => {
    const panel = await replacedAll()
    panel.refused.value = { cells: [{ sheet: 'Sheet1', row: 0, col: 0 }] }
    await vi.waitFor(() =>
      expect(panel.root.textContent).toContain("The replacements weren't saved"),
    )
    expect(panel.root.textContent).not.toContain('Replaced')
  })

  it.each([
    ['other cells', [{ sheet: 'Sheet2', row: 0, col: 0 }]],
    ['no cells, as an offline row insert is', []],
  ])('keeps the count when a later change to %s is refused', async (_, cells) => {
    const panel = await replacedAll()
    panel.refused.value = { cells }
    await nextTick()
    expect(panel.root.textContent).toContain('Replaced 1 cell(s)')
  })

  it('never shows the count when the change is refused while it is being written', async () => {
    let onWrite = () => {}
    const panel = mountPanel({ write: () => onWrite() })
    await panel.type('Find', 'apple')
    await panel.type('Replace with', 'pear')
    await vi.waitFor(() => expect(panel.root.textContent).toContain('1 of 1'))
    let release = () => {}
    onWrite = () => {
      panel.refused.value = { cells: [{ sheet: 'Sheet1', row: 0, col: 0 }] }
      panel.delaySearch(new Promise<void>((resolve) => (release = resolve)))
    }
    panel.click('Replace all')
    await vi.waitFor(() => expect(panel.refused.value).not.toBeNull())
    await nextTick()
    release()
    await vi.waitFor(() =>
      expect(panel.root.textContent).toContain("The replacements weren't saved"),
    )
    expect(panel.root.textContent).not.toContain('Replaced')
  })
})
