import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createApp,
  defineComponent,
  h,
  nextTick,
  ref,
  Teleport,
  useTemplateRef,
  watch,
  type SetupContext,
} from 'vue'

import SheetMenuBar, { type SheetMenu } from './SheetMenuBar.vue'
import { focusReturner } from './useContextMenu.js'

const subContent = vi.hoisted((): Record<string, unknown>[] => [])

vi.mock('reka-ui', async (importOriginal) => {
  const reka = await importOriginal<typeof import('reka-ui')>()
  const MenubarSubContent = (_: unknown, { attrs, slots }: SetupContext) => {
    subContent.push(attrs)
    return h(reka.MenubarSubContent, attrs, slots)
  }
  return { ...reka, MenubarSubContent }
})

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
afterEach(() => cleanup?.())

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountBar(menus: SheetMenu[], openComments?: () => void, onItemRan?: () => void) {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () => h(SheetMenuBar, { menus, openComments, onItemRan }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  return root
}

const trigger = (root: HTMLElement, label: string) =>
  root.querySelector<HTMLButtonElement>(`[data-menu="${label.toLowerCase()}"]`)!
const openMenu = () => document.querySelector('[role="menu"]')
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]:not([data-menu])')].find((el) =>
    el.textContent?.includes(label),
  )
const press = (el: Element, key: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
const pointerDown = (el: Element) =>
  el.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }))
const hover = (el: Element) => el.dispatchEvent(new MouseEvent('pointerenter'))
const openLabels = () =>
  [...document.querySelectorAll('[role="menuitem"]:not([data-menu])')].map((el) =>
    el.textContent?.trim(),
  )

function menus() {
  const zoomIn = vi.fn()
  const exportCsv = vi.fn()
  return {
    zoomIn,
    exportCsv,
    list: [
      { key: 'file', label: 'File', options: [{ label: 'Download as CSV', onClick: exportCsv }] },
      { key: 'edit', label: 'Edit', options: [{ label: 'Find and replace', onClick: vi.fn() }] },
      { key: 'view', label: 'View', options: [{ label: 'Zoom in', onClick: zoomIn }] },
      { key: 'insert', label: 'Insert', options: [{ label: 'Chart…', onClick: vi.fn() }] },
      { key: 'format', label: 'Format', options: [{ label: 'Bold', onClick: vi.fn() }] },
      { key: 'data', label: 'Data', options: [{ label: 'Smart Fill', onClick: vi.fn() }] },
    ],
  }
}

describe('SheetMenuBar', () => {
  it('shows each menu as a labelled button, in order', () => {
    const root = mountBar(menus().list)
    const names = [...root.querySelectorAll('.sn-menubar-wide [data-menu]')].map((b) =>
      b.textContent?.trim(),
    )
    expect(names).toEqual(['File', 'Edit', 'View', 'Insert', 'Format', 'Data'])
    expect(root.querySelector('nav')!.getAttribute('aria-label')).toBe('Spreadsheet menus')
  })

  it('switches to the hovered label while a menu is open, without a click', async () => {
    const root = mountBar(menus().list)
    pointerDown(trigger(root, 'File'))
    await settle()
    expect(openLabels()).toEqual(['Download as CSV'])
    expect(document.body.style.pointerEvents).not.toBe('none')
    hover(trigger(root, 'Edit'))
    await settle()
    expect(openLabels()).toEqual(['Find and replace'])
    hover(trigger(root, 'Data'))
    await settle()
    expect(openLabels()).toEqual(['Smart Fill'])
  })

  it('opens nothing on hover while every menu is closed', async () => {
    const root = mountBar(menus().list)
    hover(trigger(root, 'Edit'))
    await settle()
    expect(openMenu()).toBeNull()
  })

  it('closes when the open label is pressed again', async () => {
    const root = mountBar(menus().list)
    pointerDown(trigger(root, 'File'))
    await settle()
    expect(openMenu()).not.toBeNull()
    pointerDown(trigger(root, 'File'))
    await settle()
    expect(openMenu()).toBeNull()
  })

  it('closes on a press outside the bar', async () => {
    const root = mountBar(menus().list)
    pointerDown(trigger(root, 'File'))
    await settle()
    pointerDown(document.body)
    await settle()
    expect(openMenu()).toBeNull()
  })

  it('moves between open menus with the left and right arrows, wrapping at the ends', async () => {
    const root = mountBar(menus().list)
    press(trigger(root, 'File'), 'Enter')
    await settle()
    press(document.activeElement!, 'ArrowRight')
    await settle()
    expect(openLabels()).toEqual(['Find and replace'])
    press(document.activeElement!, 'ArrowLeft')
    await settle()
    press(document.activeElement!, 'ArrowLeft')
    await settle()
    expect(openLabels()).toEqual(['Smart Fill'])
  })

  it('draws its items exactly as the Dropdown behind Writer’s menu does', async () => {
    const options = [
      {
        group: 'Edit',
        hideLabel: true,
        options: [
          { label: 'Undo', icon: 'lucide-undo-2', onClick: vi.fn() },
          { label: 'Redo', icon: 'lucide-redo-2', disabled: true, onClick: vi.fn() },
          { label: 'Paste', icon: 'lucide-clipboard', submenu: [{ label: 'Values' }] },
        ],
      },
      { group: 'Plain', hideLabel: true, options: [{ label: 'Plain', onClick: vi.fn() }] },
    ]
    const look = () => {
      const content = document.querySelector('[data-slot="content"]')!
      return [content, ...content.querySelectorAll('*')].map((el) => el.getAttribute('class'))
    }

    const root = mountBar([{ key: 'edit', label: 'Edit', options }])
    press(trigger(root, 'Edit'), 'Enter')
    await settle()
    const barLook = look()
    expect(barLook.length).toBeGreaterThan(8)
    cleanup?.()
    await settle()

    const { Dropdown } = await import('frappe-ui')
    const host = document.createElement('div')
    document.body.append(host)
    const writer = createApp({
      setup: () => () => h(Dropdown, { options, align: 'start', open: true }),
    })
    writer.mount(host)
    cleanup = () => {
      writer.unmount()
      host.remove()
    }
    await settle()
    expect(look()).toEqual(barLook)
  })

  it('closes on Escape, back to the label, without running anything', async () => {
    const { list, exportCsv } = menus()
    const itemRan = vi.fn()
    const root = mountBar(list, undefined, itemRan)
    trigger(root, 'File').focus()
    press(trigger(root, 'File'), 'Enter')
    await settle()
    expect(menuItem('Download as CSV')).toBeDefined()
    press(document.activeElement!, 'Escape')
    await settle()
    expect(openMenu()).toBeNull()
    expect(document.activeElement).toBe(trigger(root, 'File'))
    expect(exportCsv).not.toHaveBeenCalled()
    expect(itemRan).not.toHaveBeenCalled()
  })

  it('leaves the label once an item has run, and says so', async () => {
    const { list, zoomIn } = menus()
    const itemRan = vi.fn()
    const root = mountBar(list, undefined, itemRan)
    trigger(root, 'View').focus()
    press(trigger(root, 'View'), 'Enter')
    await settle()
    expect(openMenu()).not.toBeNull()
    menuItem('Zoom in')!.click()
    await settle()
    expect(openMenu()).toBeNull()
    expect(zoomIn).toHaveBeenCalledOnce()
    expect(document.activeElement).not.toBe(trigger(root, 'View'))
    expect(itemRan).toHaveBeenCalledOnce()
  })

  it('leaves focus in a box the item opened, as Insert → Note does', async () => {
    const noteOpen = ref(false)
    const NoteBox = defineComponent(() => {
      const box = useTemplateRef<HTMLTextAreaElement>('box')
      watch(box, (el) => el?.focus())
      return () =>
        h(Teleport, { to: 'body' }, [
          h('div', { 'data-dismissable-layer': '' }, [
            h('textarea', { ref: 'box', 'aria-label': 'Note' }),
          ]),
        ])
    })
    const itemRan = vi.fn()
    const list = [
      {
        key: 'insert',
        label: 'Insert',
        options: [{ label: 'Note', onClick: () => (noteOpen.value = true) }],
      },
    ]
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp({
      setup: () => () => [
        h(SheetMenuBar, { menus: list, onItemRan: itemRan }),
        noteOpen.value && h(NoteBox),
      ],
    })
    app.mount(root)
    cleanup = () => {
      app.unmount()
      root.remove()
    }
    trigger(root, 'Insert').focus()
    press(trigger(root, 'Insert'), 'Enter')
    await settle()
    menuItem('Note')!.click()
    await settle()
    expect(openMenu()).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Note')
    expect(itemRan).not.toHaveBeenCalled()
  })

  it('leaves the label after an item in a submenu has run', async () => {
    const options = [{ label: 'Zoom', submenu: [{ label: 'Reset zoom', onClick: vi.fn() }] }]
    const itemRan = vi.fn()
    const root = mountBar([{ key: 'view', label: 'View', options }], undefined, itemRan)
    trigger(root, 'View').focus()
    press(trigger(root, 'View'), 'Enter')
    await settle()
    const row = menuItem('Zoom')!
    row.focus()
    press(row, 'ArrowRight')
    await settle()
    menuItem('Reset zoom')!.click()
    await settle()
    expect(openMenu()).toBeNull()
    expect(document.activeElement).not.toBe(trigger(root, 'View'))
    expect(itemRan).toHaveBeenCalledOnce()
  })

  it('adds Insert → Comment when the surface has a comments panel', async () => {
    const openComments = vi.fn()
    const root = mountBar(menus().list, openComments)
    press(trigger(root, 'Insert'), 'Enter')
    await settle()
    menuItem('Comment')!.click()
    expect(openComments).toHaveBeenCalledOnce()
  })

  it('gives a viewer with no Insert menu one for Comment, after View', () => {
    const list = menus().list.filter((m) => m.key !== 'insert' && m.key !== 'format')
    const root = mountBar(list, vi.fn())
    const names = [...root.querySelectorAll('.sn-menubar-wide [data-menu]')].map((b) =>
      b.textContent?.trim(),
    )
    expect(names).toEqual(['File', 'Edit', 'View', 'Insert', 'Data'])
  })

  it('starts a submenu level with the row that opened it', async () => {
    const options = [{ label: 'Number', submenu: [{ label: 'Plain text', onClick: vi.fn() }] }]
    const root = mountBar([{ key: 'format', label: 'Format', options }])
    press(trigger(root, 'Format'), 'Enter')
    await settle()
    const row = menuItem('Number')!
    row.focus()
    press(row, 'ArrowRight')
    await settle()
    expect(menuItem('Plain text')).toBeDefined()
    expect(subContent.at(-1)?.alignOffset).toBe(-6)
  })

  it('folds the six menus into one Menu, each a submenu, for a narrow header', async () => {
    const { list, zoomIn } = menus()
    const root = mountBar(list)
    const menu = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Menu')!
    press(menu, 'Enter')
    await settle()
    expect(openLabels()).toEqual(['File', 'Edit', 'View', 'Insert', 'Format', 'Data'])
    const view = menuItem('View')!
    view.focus()
    press(view, 'ArrowRight')
    await settle()
    menuItem('Zoom in')!.click()
    await settle()
    expect(zoomIn).toHaveBeenCalledOnce()
  })

  describe('opened from the keyboard shortcut', () => {
    function mountWithRef(list: SheetMenu[], onItemRan?: () => void) {
      const root = document.createElement('div')
      document.body.append(root)
      const grid = document.createElement('button')
      grid.setAttribute('aria-label', 'Grid')
      root.append(grid)
      const bar = ref<{ openByKey: (key: string, restore: () => void) => boolean } | null>(null)
      const app = createApp({
        setup: () => () => h(SheetMenuBar, { ref: bar, menus: list, onItemRan }),
      })
      const host = document.createElement('div')
      root.append(host)
      app.mount(host)
      cleanup = () => {
        app.unmount()
        root.remove()
      }
      grid.focus()
      return { root, grid, bar }
    }

    it('opens the menu with focus inside it; arrows move, Escape goes back to the grid', async () => {
      const { list, exportCsv } = menus()
      const itemRan = vi.fn()
      const { grid, bar } = mountWithRef(list, itemRan)
      expect(bar.value!.openByKey('edit', focusReturner(grid))).toBe(true)
      await settle()
      expect(openLabels()).toEqual(['Find and replace'])
      expect(openMenu()!.contains(document.activeElement)).toBe(true)
      press(document.activeElement!, 'ArrowDown')
      await settle()
      expect(document.activeElement?.textContent?.trim()).toBe('Find and replace')
      press(document.activeElement!, 'ArrowRight')
      await settle()
      expect(openLabels()).toEqual(['Zoom in'])
      press(document.activeElement!, 'Escape')
      await settle()
      expect(openMenu()).toBeNull()
      expect(document.activeElement).toBe(grid)
      expect(exportCsv).not.toHaveBeenCalled()
      expect(itemRan).not.toHaveBeenCalled()
    })

    it('still says an item ran, so the grid takes focus back', async () => {
      const { list, zoomIn } = menus()
      const itemRan = vi.fn()
      const { grid, bar } = mountWithRef(list, itemRan)
      bar.value!.openByKey('view', focusReturner(grid))
      await settle()
      menuItem('Zoom in')!.click()
      await settle()
      expect(zoomIn).toHaveBeenCalledOnce()
      expect(itemRan).toHaveBeenCalledOnce()
    })

    it('opens nothing for a menu the bar does not have', async () => {
      const list = menus().list.filter((m) => m.key !== 'insert')
      const { bar } = mountWithRef(list)
      expect(bar.value!.openByKey('insert', vi.fn())).toBe(false)
      expect(bar.value!.openByKey('tools', vi.fn())).toBe(false)
      await settle()
      expect(openMenu()).toBeNull()
    })

    it('opens the folded Menu when the header is too narrow for the six labels', async () => {
      const { root, bar } = mountWithRef(menus().list)
      root.querySelector<HTMLElement>('.sn-menubar-wide')!.style.display = 'none'
      expect(bar.value!.openByKey('edit', vi.fn())).toBe(true)
      await settle()
      expect(openLabels()).toEqual(['File', 'Edit', 'View', 'Insert', 'Format', 'Data'])
    })

    it('keeps the first place to go back to when a second menu key is pressed', async () => {
      const { grid, bar } = mountWithRef(menus().list)
      bar.value!.openByKey('file', focusReturner(grid))
      await settle()
      bar.value!.openByKey('edit', focusReturner(document.activeElement))
      await settle()
      expect(openLabels()).toEqual(['Find and replace'])
      press(document.activeElement!, 'Escape')
      await settle()
      expect(openMenu()).toBeNull()
      expect(document.activeElement).toBe(grid)
    })

    it('leaves focus where a press outside the menu put it', async () => {
      const { root, grid, bar } = mountWithRef(menus().list)
      const input = document.createElement('input')
      root.append(input)
      bar.value!.openByKey('edit', focusReturner(grid))
      await settle()
      pointerDown(input)
      input.focus()
      await settle()
      expect(openMenu()).toBeNull()
      expect(document.activeElement).toBe(input)
    })
  })
})
