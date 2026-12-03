import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import SheetContextMenu from './SheetContextMenu.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
}))

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

type Mode = 'cell' | 'colHeader' | 'rowHeader'

function mountMenu(mode: Mode, rowCount: number, colCount: number) {
  const root = document.createElement('div')
  const onAutoFitRow = vi.fn()
  const onAutoFitCol = vi.fn()
  const app = createApp({
    setup: () => () =>
      h(SheetContextMenu, {
        menu: { x: 0, y: 0, bottom: 0, useBottom: false, maxH: 600, targetCol: 0, mode },
        freezeRows: 0,
        freezeCols: 0,
        hasHiddenRows: false,
        hasHiddenCols: false,
        canPaste: false,
        rangeProtected: false,
        rowCount,
        colCount,
        onAutoFitRow,
        onAutoFitCol,
      }),
  })
  app.mount(root)
  cleanup = () => app.unmount()
  const buttons = [...root.querySelectorAll('button')]
  const labels = buttons.map((b) => b.textContent?.trim())
  const click = (label: string) => buttons[labels.indexOf(label)]?.click()
  return { labels, click, onAutoFitRow, onAutoFitCol }
}

describe('SheetContextMenu', () => {
  it.each<[Mode, string[]]>([
    ['colHeader', ['Delete 6 columns', 'Hide 6 columns']],
    ['rowHeader', ['Delete 12 rows', 'Hide 12 rows']],
    ['cell', ['Delete 12 rows', 'Delete 6 columns']],
  ])('on a %s says how many it deletes or hides', (mode, expected) => {
    expect(mountMenu(mode, 12, 6).labels).toEqual(expect.arrayContaining(expected))
  })

  it.each<[Mode, string[]]>([
    ['colHeader', ['Delete column', 'Hide column']],
    ['rowHeader', ['Delete row', 'Hide row']],
  ])('on one %s needs no count', (mode, expected) => {
    expect(mountMenu(mode, 1, 1).labels).toEqual(expect.arrayContaining(expected))
  })

  it('offers both fits on cells', () => {
    const m = mountMenu('cell', 12, 6)
    m.click('Auto-fit width')
    expect(m.onAutoFitCol).toHaveBeenCalledTimes(1)
    m.click('Auto-fit height')
    expect(m.onAutoFitRow).toHaveBeenCalledTimes(1)
  })
})
