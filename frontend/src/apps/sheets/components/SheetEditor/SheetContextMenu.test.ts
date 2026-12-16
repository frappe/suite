import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import SheetContextMenu from './SheetContextMenu.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
}))

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

type Mode = 'cell' | 'colHeader' | 'rowHeader'

const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const label = (el: Element) => el.textContent?.trim()

async function mountMenu(
  mode: Mode,
  rowCount: number,
  colCount: number,
  { frozen = 0, canArrange = true } = {},
) {
  const root = document.createElement('div')
  document.body.append(root)
  const on = {
    onAutoFitRow: vi.fn(),
    onAutoFitCol: vi.fn(),
    onDeleteRow: vi.fn(),
    onLink: vi.fn(),
    onClose: vi.fn(),
  }
  const app = createApp({
    setup: () => () =>
      h(SheetContextMenu, {
        menu: { x: 0, y: 0, targetCol: 0, mode },
        freezeRows: frozen,
        freezeCols: frozen,
        hasHiddenRows: false,
        hasHiddenCols: false,
        canPaste: false,
        rangeProtected: false,
        canArrange,
        rowCount,
        colCount,
        ...on,
      }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await settle()
  const labels = items().map(label)
  const click = async (text: string) => {
    items()
      .find((el) => label(el) === text)
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
  }
  return { root, labels, click, ...on }
}

const groups = () =>
  [...document.querySelectorAll('[data-slot="group"]')].map((g) =>
    [...g.querySelectorAll('[role="menuitem"]')].map(label),
  )
const press = async (key: string) => {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
  await settle()
}

describe('SheetContextMenu', () => {
  it.each<[Mode, string[]]>([
    ['colHeader', ['Delete 6 columns', 'Hide 6 columns']],
    ['rowHeader', ['Delete 12 rows', 'Hide 12 rows']],
    ['cell', ['Delete 12 rows', 'Delete 6 columns']],
  ])('on a %s says how many it deletes or hides', async (mode, expected) => {
    expect((await mountMenu(mode, 12, 6)).labels).toEqual(expect.arrayContaining(expected))
  })

  it.each<[Mode, string[]]>([
    ['colHeader', ['Delete column', 'Hide column']],
    ['rowHeader', ['Delete row', 'Hide row']],
  ])('on one %s needs no count', async (mode, expected) => {
    expect((await mountMenu(mode, 1, 1)).labels).toEqual(expect.arrayContaining(expected))
  })

  it.each<[Mode, string[]]>([
    ['colHeader', ['Freeze columns up to this column', 'Unfreeze columns']],
    ['rowHeader', ['Freeze rows up to this row', 'Unfreeze rows']],
    [
      'cell',
      [
        'Freeze rows up to this row',
        'Unfreeze rows',
        'Freeze columns up to this column',
        'Unfreeze columns',
      ],
    ],
  ])('on a %s names each freeze action one way', async (mode, expected) => {
    const m = await mountMenu(mode, 1, 1, { frozen: 2 })
    expect(m.labels.filter((l) => /freeze/i.test(l ?? ''))).toEqual(expected)
  })

  it('offers both fits on cells', async () => {
    const m = await mountMenu('cell', 12, 6)
    await m.click('Auto-fit width')
    expect(m.onAutoFitCol).toHaveBeenCalledTimes(1)
    expect(m.onClose).toHaveBeenCalled()
  })

  it('keeps the cell items in today’s order, in groups split by divider lines', async () => {
    await mountMenu('cell', 1, 1)
    expect(groups()).toEqual([
      ['Insert row above', 'Insert row below', 'Delete row'],
      ['Insert column left', 'Insert column right', 'Delete column'],
      ['Auto-fit width', 'Auto-fit height'],
      ['Freeze rows up to this row', 'Freeze columns up to this column'],
      ['Sort A → Z', 'Sort Z → A', 'Sort range…'],
      ['Data validation…', 'Conditional format…', 'Protect range'],
      ['Split text to columns'],
      ['Insert pivot table…', 'Insert chart…', 'Insert slicer', 'Link…'],
    ])
  })

  it('opens the link dialog from Link… with the link icon', async () => {
    const m = await mountMenu('cell', 1, 1)
    const link = items().find((el) => label(el) === 'Link…')!
    expect(link.querySelector('.lucide-link, [class*="lucide-link"]')).not.toBeNull()
    await m.click('Link…')
    expect(m.onLink).toHaveBeenCalledTimes(1)
    expect(m.onClose).toHaveBeenCalled()
  })

  it.each<Mode>(['colHeader', 'rowHeader'])('leaves Link… off the %s menu', async (mode) => {
    expect((await mountMenu(mode, 1, 1)).labels).not.toContain('Link…')
  })

  it('draws only the delete items in red', async () => {
    await mountMenu('cell', 1, 1)
    const red = items()
      .filter((el) => el.querySelector('.text-ink-red-7'))
      .map(label)
    expect(red).toEqual(['Delete row', 'Delete column'])
  })

  it('draws the menu inside its .sn-ctx-menu box, so a click on it counts as inside', async () => {
    const { root } = await mountMenu('cell', 1, 1)
    const content = document.querySelector<HTMLElement>('[data-slot="content"]')!
    expect(root.contains(content)).toBe(true)
    expect(content.closest('.sn-ctx-menu')).not.toBeNull()
  })

  it('runs the highlighted item on Enter and closes on Escape', async () => {
    const m = await mountMenu('cell', 1, 1)
    await press('ArrowDown')
    await press('ArrowDown')
    await press('ArrowDown')
    expect(label(document.activeElement!)).toBe('Delete row')
    await press('Enter')
    expect(m.onDeleteRow).toHaveBeenCalledTimes(1)

    const n = await mountMenu('cell', 1, 1)
    await press('Escape')
    expect(n.onDeleteRow).not.toHaveBeenCalled()
    expect(n.onClose).toHaveBeenCalled()
  })

  it('says why arranging is off and greys those items out', async () => {
    await mountMenu('cell', 1, 1, { canArrange: false })
    expect(document.querySelector('[data-slot="group-label"]')?.textContent).toContain(
      'need internet',
    )
    const deleteRow = items().find((el) => label(el) === 'Delete row')!
    expect(deleteRow.hasAttribute('data-disabled')).toBe(true)
  })
})
