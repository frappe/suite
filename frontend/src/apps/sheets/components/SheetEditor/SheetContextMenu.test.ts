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
  { frozen = 0, canArrange = true, canPaste = false, rangeProtected = false } = {},
) {
  cleanup?.()
  const root = document.createElement('div')
  document.body.append(root)
  const on = {
    onAutoFitRow: vi.fn(),
    onAutoFitCol: vi.fn(),
    onDeleteRow: vi.fn(),
    onValidation: vi.fn(),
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
        canPaste,
        rangeProtected,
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

const subTriggers = () => items().filter((el) => el.hasAttribute('aria-haspopup'))
const openSub = async (text: string) => {
  items()
    .find((el) => label(el) === text)
    ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await settle()
}
const leadingIcon = (el: Element) =>
  [...(el.querySelector('[class*="lucide-"]')?.classList ?? [])].find((c) =>
    c.startsWith('lucide-'),
  )

async function everyItem() {
  const seen = new Map<string, { disabled: boolean; icon?: string }>()
  const note = () =>
    items().forEach((el) =>
      seen.set(label(el)!, { disabled: el.hasAttribute('data-disabled'), icon: leadingIcon(el) }),
    )
  note()
  for (const trigger of subTriggers().map(label)) {
    await openSub(trigger!)
    note()
  }
  return seen
}

const CELL_ACTIONS_BEFORE = [
  'Paste values only',
  'Paste formats only',
  'Paste formulas only',
  'Insert row above',
  'Insert row below',
  'Delete row',
  'Insert column left',
  'Insert column right',
  'Delete column',
  'Auto-fit width',
  'Auto-fit height',
  'Freeze rows up to this row',
  'Unfreeze rows',
  'Freeze columns up to this column',
  'Unfreeze columns',
  'Sort A → Z',
  'Sort Z → A',
  'Sort range…',
  'Data validation…',
  'Conditional format…',
  'Protect range',
  'Split text to columns',
  'Insert pivot table…',
  'Insert chart…',
  'Insert slicer',
  'Link…',
]
const DISABLED_OFFLINE_BEFORE = [
  'Insert row above',
  'Insert row below',
  'Delete row',
  'Insert column left',
  'Insert column right',
  'Delete column',
  'Sort A → Z',
  'Sort Z → A',
  'Sort range…',
]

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
    await mountMenu(mode, 1, 1, { frozen: 2 })
    const labels = [...(await everyItem()).keys()]
    expect(labels.filter((l) => /freeze/i.test(l) && !/&/.test(l))).toEqual(expected)
  })

  it('offers both fits on cells', async () => {
    const m = await mountMenu('cell', 12, 6)
    await openSub('Resize & freeze')
    await m.click('Auto-fit width')
    expect(m.onAutoFitCol).toHaveBeenCalledTimes(1)
    expect(m.onClose).toHaveBeenCalled()
  })

  it('groups the cell items with the rarer ones in submenus', async () => {
    await mountMenu('cell', 1, 1, { canPaste: true, frozen: 2 })
    expect(groups()).toEqual([
      ['Paste special'],
      ['Insert row above', 'Insert row below', 'Insert column left', 'Insert column right'],
      ['Delete row', 'Delete column'],
      ['Sort A → Z', 'Sort Z → A', 'Sort range…'],
      ['Link…', 'Insert chart…', 'Insert pivot table…', 'Insert slicer'],
      ['Resize & freeze', 'View more cell actions'],
    ])
    await openSub('Paste special')
    expect(groups().slice(6)).toEqual([
      ['Paste values only', 'Paste formats only', 'Paste formulas only'],
    ])
    await openSub('Resize & freeze')
    expect(groups().slice(6)).toEqual([
      ['Auto-fit width', 'Auto-fit height'],
      [
        'Freeze rows up to this row',
        'Unfreeze rows',
        'Freeze columns up to this column',
        'Unfreeze columns',
      ],
    ])
    await openSub('View more cell actions')
    expect(groups().slice(6)).toEqual([
      ['Data validation…', 'Conditional format…', 'Protect range'],
      ['Split text to columns'],
    ])
  })

  it('keeps every cell action reachable, with the same ones greyed out offline', async () => {
    await mountMenu('cell', 1, 1, { canPaste: true, frozen: 2, canArrange: false })
    const seen = await everyItem()
    expect([...seen.keys()]).toEqual(expect.arrayContaining(CELL_ACTIONS_BEFORE))
    const disabled = [...seen].flatMap(([k, v]) => (v.disabled ? [k] : []))
    expect(disabled.sort()).toEqual([...DISABLED_OFFLINE_BEFORE].sort())

    await mountMenu('cell', 1, 1, { rangeProtected: true })
    expect([...(await everyItem()).keys()]).toContain('Remove protection')
  })

  it.each<Mode>(['cell', 'colHeader', 'rowHeader'])(
    'gives every item on the %s menu its own icon',
    async (mode) => {
      await mountMenu(mode, 1, 1, { canPaste: true, frozen: 2 })
      const icons = [...(await everyItem()).values()].map((v) => v.icon)
      expect(icons.every(Boolean)).toBe(true)
      expect(icons.length).toBe(new Set(icons).size)
    },
  )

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
    for (let i = 0; i < 5; i++) await press('ArrowDown')
    expect(label(document.activeElement!)).toBe('Delete row')
    await press('Enter')
    expect(m.onDeleteRow).toHaveBeenCalledTimes(1)

    const n = await mountMenu('cell', 1, 1)
    await press('Escape')
    expect(n.onDeleteRow).not.toHaveBeenCalled()
    expect(n.onClose).toHaveBeenCalled()
  })

  it('opens a submenu with ArrowRight and runs its item on Enter', async () => {
    const m = await mountMenu('cell', 1, 1)
    for (let i = 0; i < 15; i++) await press('ArrowDown')
    expect(label(document.activeElement!)).toBe('View more cell actions')
    await press('ArrowRight')
    expect(label(document.activeElement!)).toBe('Data validation…')
    await press('Enter')
    expect(m.onValidation).toHaveBeenCalledTimes(1)
  })

  it.each([
    [
      'past the top and right edges',
      { left: 900, right: 1030, top: -97, bottom: 430 },
      '-14px 105px',
    ],
    ['flush against the bottom edge', { left: 100, right: 300, top: 600, bottom: 768 }, '0px -8px'],
    ['well inside the window', { left: 100, right: 300, top: 100, bottom: 400 }, ''],
  ])('keeps a menu 8 px off the window edges when it sits %s', async (_, box, shift) => {
    await mountMenu('cell', 1, 1)
    const wrapper = document.querySelector<HTMLElement>('[data-reka-popper-content-wrapper]')!
    wrapper.getBoundingClientRect = () => ({
      ...box,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => box,
    })
    wrapper.style.setProperty('--moved', '1')
    await settle()
    expect(wrapper.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe(shift)
  })

  const boxOf = (box: { left: number; right: number; top: number; bottom: number }) => () =>
    new DOMRect(box.left, box.top, box.right - box.left, box.bottom - box.top)

  async function openSubmenu() {
    await mountMenu('cell', 1, 1)
    for (let i = 0; i < 15; i++) await press('ArrowDown')
    await press('ArrowRight')
    const wrappers = [
      ...document.querySelectorAll<HTMLElement>('[data-reka-popper-content-wrapper]'),
    ]
    expect(wrappers).toHaveLength(2)
    const parent = wrappers[0]!.querySelector<HTMLElement>('[role="menu"]')!
    return { parent, sub: wrappers[1]! }
  }

  it('flips a submenu left of its menu instead of over it, and marks it left so the mouse can still reach it', async () => {
    const { parent, sub } = await openSubmenu()
    expect(sub.querySelector<HTMLElement>(':scope > *')?.dataset.side).toBe('right')
    parent.getBoundingClientRect = boxOf({ left: 680, right: 900, top: 100, bottom: 500 })
    sub.getBoundingClientRect = boxOf({ left: 898, right: 1020, top: 300, bottom: 400 })
    sub.style.setProperty('--moved', '1')
    await settle()
    expect(sub.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe('-338px 0px')
    expect(sub.querySelector<HTMLElement>(':scope > *')?.dataset.side).toBe('left')
    sub.getBoundingClientRect = boxOf({ left: 698, right: 820, top: 300, bottom: 400 })
    sub.style.setProperty('--moved', '2')
    await settle()
    expect(sub.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe('')
    expect(sub.querySelector<HTMLElement>(':scope > *')?.dataset.side).toBe('right')
  })

  it('keeps a submenu where reka put it when it fits on the right', async () => {
    const { parent, sub } = await openSubmenu()
    parent.getBoundingClientRect = boxOf({ left: 500, right: 720, top: 100, bottom: 500 })
    sub.getBoundingClientRect = boxOf({ left: 724, right: 840, top: 300, bottom: 400 })
    sub.style.setProperty('--moved', '1')
    await settle()
    expect(sub.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe('')
  })

  it('still slides a submenu in from the edge when neither side has room', async () => {
    const { parent, sub } = await openSubmenu()
    parent.getBoundingClientRect = boxOf({ left: 60, right: 900, top: 100, bottom: 500 })
    sub.getBoundingClientRect = boxOf({ left: 898, right: 1020, top: 300, bottom: 400 })
    sub.style.setProperty('--moved', '1')
    await settle()
    expect(sub.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe('-4px 0px')
  })

  it('leaves a menu alone until reka has placed it', async () => {
    await mountMenu('cell', 1, 1)
    const wrapper = document.querySelector<HTMLElement>('[data-reka-popper-content-wrapper]')!
    const box = { left: 100, right: 300, top: -900, bottom: -400 }
    wrapper.getBoundingClientRect = () => ({
      ...box,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => box,
    })
    wrapper.style.transform = 'translate(0, -200%)'
    await settle()
    expect(wrapper.querySelector<HTMLElement>(':scope > *')?.style.translate).toBe('')
  })

  it('marks a right-button release over an item as handled, so reka does not run it', async () => {
    await mountMenu('cell', 1, 1)
    const release = (button: number) => {
      const event = new MouseEvent('pointerup', { button, bubbles: true, cancelable: true })
      items()
        .find((el) => label(el) === 'Delete row')
        ?.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(release(2)).toBe(true)
    expect(release(0)).toBe(false)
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
