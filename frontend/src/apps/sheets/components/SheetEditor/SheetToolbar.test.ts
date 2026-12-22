import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, isRef, nextTick, ref } from 'vue'

import { requireTestElement } from '@/platform/testing/dom'

import { cellEditPlace } from './cellEditTools'
import SheetToolbar from './SheetToolbar.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Dropdown')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Tooltip')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/ItemListRow')),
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

function mountRow(props: Record<string, unknown> = {}, slots: Record<string, () => unknown> = {}) {
  const handlers = {
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onSort: vi.fn(),
    onMerge: vi.fn(),
    'onUpdate:showSortFilter': vi.fn(),
    onToggleFormat: vi.fn(),
    onAdjustDecimals: vi.fn(),
    onNumberFormat: vi.fn(),
    onToggleFormatPainter: vi.fn(),
    onAdjustFontSize: vi.fn(),
    onSetFontSize: vi.fn(),
    onInsertLink: vi.fn(),
    onInsertChart: vi.fn(),
    onClearFormatting: vi.fn(),
    onApplyBorder: vi.fn(),
    'onUpdate:borderColor': vi.fn(),
    'onUpdate:borderStyle': vi.fn(),
  }
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(
        SheetToolbar,
        {
          readOnly: false,
          activeFormat: {},
          numberFormatDropdownOptions: [{ label: 'Number', onClick: vi.fn() }],
          numberFormatLabel: 'General',
          currencyDropdownOptions: [{ label: 'INR (₹)', onClick: vi.fn() }],
          activeNumberFormatType: '',
          activeCurrencySymbol: '₹',
          alignDropdownOptions: [{ label: 'Left', onClick: vi.fn() }],
          hAlignIcon: 'lucide-align-left',
          canUndo: true,
          canRedo: true,
          isPaintingFormat: false,
          showSortFilter: false,
          textWrapDropdownOptions: [{ label: 'Wrap', onClick: vi.fn() }],
          textWrapIcon: 'lucide-wrap-text',
          borderColor: '#000000',
          borderStyle: 'thin',
          fontFamilyDropdownOptions: [
            { label: 'Inter', onClick: vi.fn() },
            { label: 'Georgia', onClick: vi.fn() },
          ],
          fontFamilyLabel: 'Inter',
          fontFamilyNames: ['Inter', 'Georgia'],
          ...handlers,
          ...Object.fromEntries(Object.entries(props).map(([k, v]) => [k, isRef(v) ? v.value : v])),
        },
        slots,
      ),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  return { root, handlers }
}

const named = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('button, input')].map(
    (el) => el.getAttribute('aria-label') || el.textContent?.trim(),
  )
const button = (root: HTMLElement, label: string) =>
  root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!

describe('SheetToolbar (row 2)', () => {
  it('holds only the tools, undo first', () => {
    const { root } = mountRow()
    expect(named(root)).toEqual([
      'Undo',
      'Redo',
      'Format painter',
      'Clear formatting',
      'Number format: General',
      'Currency: ₹',
      'Percent',
      'Fewer decimal places',
      'More decimal places',
      'Font: Inter',
      'Decrease font size',
      'Font size',
      'Increase font size',
      'Bold',
      'Italic',
      'Underline',
      'Strikethrough',
      'Text colour',
      'Fill colour',
      'Borders',
      'Merge cells',
      'Alignment',
      'Text wrapping',
      'Link',
      'Chart',
      'Filter',
    ])
  })

  it('splits the tools into groups with a divider before each one after the first', () => {
    const { root } = mountRow()
    const groups = [...root.querySelectorAll<HTMLElement>('[data-tool-group]')]
    expect(groups.map((g) => g.dataset.toolGroup)).toEqual([
      'history',
      'number',
      'font',
      'size',
      'text',
      'colour',
      'cells',
      'insert',
      'data',
    ])
    expect(groups.map((g) => g.firstElementChild?.classList.contains('sn-vr'))).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ])
  })

  it('starts with the menus, then a divider, then the tools', () => {
    const { root } = mountRow({}, { menus: () => h('nav', { 'data-menus': '' }) })
    const pill = root.querySelector('.sn-toolbar')!
    const [menus, divider, tools] = [...pill.children]
    expect(menus.matches('nav[data-menus]')).toBe(true)
    expect(divider.classList.contains('sn-vr')).toBe(true)
    expect(tools.querySelector('button')?.getAttribute('aria-label')).toBe('Undo')
  })

  it('keeps the menus usable for a viewer while the tools are inert', () => {
    const { root } = mountRow({ readOnly: true }, { menus: () => h('nav', { 'data-menus': '' }) })
    expect(root.querySelector('[data-menus]')!.closest('.sn-tools--readonly')).toBeNull()
  })

  it('draws every tool with a Lucide icon, never a text glyph', () => {
    const { root } = mountRow()
    const glyphs = [...root.querySelectorAll('button')].filter(
      (b) => !b.querySelector('svg, [class*="lucide-"]'),
    )
    expect(glyphs.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim())).toEqual([])
    expect(button(root, 'Currency: ₹').innerHTML).toMatch(/indian-rupee|svg/)
  })

  it('keeps every tool in the tab order', () => {
    const { root } = mountRow()
    const skipped = [...root.querySelectorAll<HTMLElement>('button, input')].filter(
      (el) => el.tabIndex < 0,
    )
    expect(skipped).toEqual([])
  })

  it('reports the tools it does not own', () => {
    const { root, handlers } = mountRow()
    button(root, 'Undo').click()
    button(root, 'Clear formatting').click()
    button(root, 'Underline').click()
    button(root, 'Filter').click()
    button(root, 'Merge cells').click()
    button(root, 'Fewer decimal places').click()
    expect(handlers.onUndo).toHaveBeenCalledOnce()
    expect(handlers.onClearFormatting).toHaveBeenCalledOnce()
    expect(handlers.onToggleFormat).toHaveBeenCalledWith('underline')
    expect(handlers['onUpdate:showSortFilter']).toHaveBeenCalledWith(true)
    expect(handlers.onMerge).toHaveBeenCalledOnce()
    expect(handlers.onAdjustDecimals).toHaveBeenCalledWith(-1)
  })

  it('steps the font size by 1 pt with − and +, and stops at 6 and 54 pt', () => {
    const { root, handlers } = mountRow({ activeFormat: { fontSize: 13 } })
    button(root, 'Decrease font size').click()
    button(root, 'Increase font size').click()
    expect(handlers.onAdjustFontSize.mock.calls).toEqual([[-1], [1]])
    cleanup?.()
    const low = mountRow({ activeFormat: { fontSize: 8 } })
    expect(button(low.root, 'Decrease font size').disabled).toBe(true)
    expect(button(low.root, 'Increase font size').disabled).toBe(false)
    cleanup?.()
    const high = mountRow({ activeFormat: { fontSize: 72 } })
    expect(button(high.root, 'Increase font size').disabled).toBe(true)
  })

  it('lists common font sizes when the size field is clicked, and keeps the caret there', async () => {
    const { root, handlers } = mountRow({ activeFormat: { fontSize: 16 } })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    expect(field.value).toBe('12')
    field.focus()
    field.click()
    await settle()
    const sizes = [...document.querySelectorAll<HTMLButtonElement>('.sn-font-sizes button')]
    expect(sizes.map((o) => o.textContent?.trim())).toEqual([
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '14',
      '18',
      '24',
      '36',
      '48',
    ])
    expect(sizes.find((o) => o.getAttribute('aria-current') === 'true')?.textContent?.trim()).toBe(
      '12',
    )
    expect(document.activeElement).toBe(field)
    sizes.find((o) => o.textContent?.trim() === '18')!.click()
    await settle()
    expect(handlers.onSetFontSize.mock.calls).toEqual([[24]])
    expect(document.querySelector('.sn-font-sizes')).toBeNull()
  })

  it('marks no listed size when the selected cells have different sizes', async () => {
    const { root } = mountRow({ activeFormat: { fontSize: 14 }, fontSizeMixed: true })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    field.focus()
    field.click()
    await settle()
    const sizes = [...document.querySelectorAll<HTMLButtonElement>('.sn-font-sizes button')]
    expect(sizes).toHaveLength(12)
    expect(sizes.filter((o) => o.getAttribute('aria-current') === 'true')).toEqual([])
  })

  it.each(['Text wrapping', 'Alignment', 'Number format: General', 'Font: Inter', 'Undo'])(
    'opens no tooltip on %s when a menu closed by the pointer puts focus back on it',
    async (label) => {
      const { root } = mountRow()
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      button(root, label).focus()
      await settle()
      expect(document.activeElement).toBe(button(root, label))
      expect(document.querySelector('[role="tooltip"]')).toBeNull()
    },
  )

  it('still opens the tooltip of a button reached from the keyboard', async () => {
    const { root } = mountRow()
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    button(root, 'Text wrapping').focus()
    await settle()
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Text wrapping')
  })

  it('still opens the tooltip of the button under the pointer', async () => {
    vi.useFakeTimers()
    try {
      const { root } = mountRow()
      button(root, 'Text wrapping').dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(1000)
      expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Text wrapping')
    } finally {
      vi.useRealTimers()
    }
  })

  it('applies a typed size once, clamped, and drops it when a listed size is picked', async () => {
    const { root, handlers } = mountRow({ activeFormat: { fontSize: 13 } })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    const type = (text: string) => {
      field.value = text
      field.dispatchEvent(new Event('input', { bubbles: true }))
    }
    field.focus()
    type('100')
    field.dispatchEvent(new Event('change', { bubbles: true }))
    expect(handlers.onSetFontSize.mock.calls).toEqual([[72]])
    field.dispatchEvent(new Event('change', { bubbles: true }))
    expect(handlers.onSetFontSize).toHaveBeenCalledOnce()

    handlers.onSetFontSize.mockClear()
    field.click()
    await settle()
    type('2')
    const size24 = [...document.querySelectorAll<HTMLButtonElement>('.sn-font-sizes button')].find(
      (o) => o.textContent?.trim() === '24',
    )!
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    size24.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    size24.click()
    field.dispatchEvent(new Event('change', { bubbles: true }))
    expect(handlers.onSetFontSize.mock.calls).toEqual([[32]])
  })

  it('stores a typed 12 as 16 px, and a typed 10.5 as 14 px', () => {
    const { root, handlers } = mountRow({ activeFormat: { fontSize: 13 } })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    for (const text of ['12', '10.5']) {
      field.value = text
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
    expect(handlers.onSetFontSize.mock.calls).toEqual([[16], [14]])
  })

  it('shows a pixel size as points, and a 14 px cell as 10.5', () => {
    expect(
      mountRow({ activeFormat: { fontSize: 14 } }).root.querySelector<HTMLInputElement>(
        'input[aria-label="Font size"]',
      )!.value,
    ).toBe('10.5')
  })

  it('shows the size of the next selection after an edit that changed nothing', async () => {
    const activeFormat = ref({ fontSize: 13 })
    const { root } = mountRow({ activeFormat })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    field.focus()
    field.value = '13'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('blur'))
    activeFormat.value = { fontSize: 32 }
    await settle()
    expect(field.value).toBe('24')
  })

  it.each(['Bold', 'Italic', 'Underline'])(
    'keeps focus where it was when %s is pressed, so an open cell edit stays open',
    (label) => {
      const { root, handlers } = mountRow()
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      button(root, label).dispatchEvent(down)
      expect(down.defaultPrevented).toBe(true)
      button(root, label).click()
      expect(handlers.onToggleFormat).toHaveBeenCalledWith(label.toLowerCase())
    },
  )

  const FORMAT_TOOLS = [
    'Number format: General',
    'Currency: ₹',
    'Percent',
    'Fewer decimal places',
    'More decimal places',
    'Font: Inter',
    'Decrease font size',
    'Increase font size',
    'Strikethrough',
    'Text colour',
    'Fill colour',
    'Borders',
    'Merge cells',
    'Alignment',
    'Text wrapping',
    'Clear formatting',
  ]

  it.each(FORMAT_TOOLS)(
    'keeps focus off %s and marks it as a cell edit tool, so an open cell edit stays open (L-92)',
    (label) => {
      const { root } = mountRow()
      const tool = button(root, label)
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      tool.dispatchEvent(down)
      expect(down.defaultPrevented).toBe(true)
      expect(cellEditPlace(tool, false)).toBe('tools')
    },
  )

  it.each(['Undo', 'Redo', 'Format painter', 'Link', 'Chart', 'Filter'])(
    'leaves %s out of the cell edit tools, so it still ends the edit first (L-92)',
    (label) => {
      const { root } = mountRow()
      const tool = button(root, label)
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      tool.dispatchEvent(down)
      expect(down.defaultPrevented).toBe(false)
      expect(cellEditPlace(tool, false)).toBeNull()
    },
  )

  it('lets the font size field take focus, inside the cell edit tools (L-92)', () => {
    const { root } = mountRow()
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    field.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
    expect(cellEditPlace(field, false)).toBe('tools')
  })

  it('leaves the font size field after a size is picked from the list (L-92)', async () => {
    const { root, handlers } = mountRow({ activeFormat: { fontSize: 14 } })
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    field.focus()
    field.click()
    await settle()
    const sizes = [...document.querySelectorAll<HTMLButtonElement>('.sn-font-sizes button')]
    sizes.find((o) => o.textContent?.trim() === '18')!.click()
    await settle()
    expect(handlers.onSetFontSize.mock.calls).toEqual([[24]])
    await vi.waitFor(() => expect(document.activeElement).not.toBe(field))
  })

  it('shows Underline as pressed on underlined cells', () => {
    const { root } = mountRow({ activeFormat: { underline: true } })
    expect(button(root, 'Underline').getAttribute('aria-pressed')).toBe('true')
  })

  it('applies borders, their colour and their line from the Borders panel', async () => {
    const { root, handlers } = mountRow()
    button(root, 'Borders').click()
    await settle()
    const panel = document.querySelector<HTMLElement>('.sn-borders')!
    const inPanel = (label: string) =>
      panel.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
    expect(
      [...panel.querySelectorAll('.sn-borders-grid button')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual([
      'All borders',
      'Outside borders',
      'Inner borders',
      'Top border',
      'Bottom border',
      'Left border',
      'Right border',
      'No border',
    ])
    inPanel('Outside borders').click()
    expect(handlers.onApplyBorder).toHaveBeenCalledWith('outside')
    inPanel('Border colour #dc2626').click()
    expect(handlers['onUpdate:borderColor']).toHaveBeenCalledWith('#dc2626')
    expect(
      [...panel.querySelectorAll('.sn-borders-lines button')].map((b) =>
        b.getAttribute('aria-label'),
      ),
    ).toEqual(['Thin', 'Medium', 'Thick', 'Dashed', 'Dotted'])
    expect(inPanel('Thin').getAttribute('aria-pressed')).toBe('true')
    inPanel('Thick').click()
    expect(handlers['onUpdate:borderStyle']).toHaveBeenCalledWith('thick')
  })

  it('starts the border colour on Default, which saves no colour', async () => {
    const { root, handlers } = mountRow({ borderColor: '' })
    button(root, 'Borders').click()
    await settle()
    const panel = document.querySelector<HTMLElement>('.sn-borders')!
    const dots = [...panel.querySelectorAll<HTMLButtonElement>('.sn-borders-colours button')]
    expect(dots[0]!.getAttribute('aria-label')).toBe('Default border color')
    expect(dots.filter((d) => d.getAttribute('aria-pressed') === 'true')).toEqual([dots[0]])
    panel.querySelector<HTMLButtonElement>('button[aria-label="Border colour #dc2626"]')!.click()
    dots[0]!.click()
    expect(handlers['onUpdate:borderColor'].mock.calls).toEqual([['#dc2626'], ['']])
  })

  it('closes the Borders panel with one Escape and puts focus back on its button', async () => {
    const { root } = mountRow()
    const trigger = button(root, 'Borders')
    trigger.focus()
    trigger.click()
    await settle()
    await new Promise((resolve) => setTimeout(resolve, 600))
    const focused = requireTestElement(document.activeElement, HTMLElement)
    expect(document.querySelector('.sn-borders')?.contains(focused)).toBe(true)

    focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()

    expect(document.querySelector('.sn-borders')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('makes the tools inert for viewers', () => {
    const { root } = mountRow({ readOnly: true })
    expect(button(root, 'Bold').closest('.sn-tools--readonly')).not.toBeNull()
  })

  it('draws the font size with no box at rest', () => {
    const { root } = mountRow()
    const field = root.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    expect(field.className).toContain('bg-transparent')
    expect(field.className).toContain('border-0')
    expect(field.className).not.toContain('border-outline-gray-2')
  })

  it('shows the Comment tool only where the surface has comments', () => {
    const openComments = vi.fn()
    const { root } = mountRow({ openComments })
    button(root, 'Comment').click()
    expect(openComments).toHaveBeenCalledOnce()
    cleanup?.()
    expect(button(mountRow().root, 'Comment')).toBeNull()
  })

  it('keeps Comment usable for a viewer, whose Link and Chart are off', () => {
    const { root } = mountRow({ readOnly: true, openComments: vi.fn() })
    expect(button(root, 'Comment').disabled).toBe(false)
    expect(button(root, 'Comment').closest('.sn-tools--readonly')).toBeNull()
    expect(button(root, 'Link').disabled).toBe(true)
    expect(button(root, 'Chart').disabled).toBe(true)
  })

  it('runs the same Link and Chart actions as the Insert menu', () => {
    const { root, handlers } = mountRow()
    button(root, 'Link').click()
    button(root, 'Chart').click()
    expect(handlers.onInsertLink).toHaveBeenCalledOnce()
    expect(handlers.onInsertChart).toHaveBeenCalledOnce()
  })

  it('shows only the font name in the Font button, in a span that truncates', () => {
    const { root } = mountRow({ fontFamilyLabel: 'Times New Roman' })
    const font = button(root, 'Font: Times New Roman')
    const name = font.querySelector('.sn-font-name')!
    expect(name.textContent?.trim()).toBe('Times New Roman')
    expect(font.classList.contains('sn-font-family')).toBe(true)
    expect(name.classList.contains('truncate')).toBe(true)
  })

  it.each(['Inter', 'Mono', 'Times New Roman'])(
    'sizes the Font button by the font list, not by the current font (%s)',
    (label) => {
      const { root } = mountRow({
        fontFamilyLabel: label,
        fontFamilyNames: ['Inter', 'Serif', 'Mono', 'System'],
      })
      const font = button(root, `Font: ${label}`)
      const sizers = [...font.querySelectorAll('.sn-font-sizer')]
      expect(sizers.map((el) => el.textContent)).toEqual(['Inter', 'Serif', 'Mono', 'System'])
      expect(sizers.every((el) => el.getAttribute('aria-hidden') === 'true')).toBe(true)
      expect(font.querySelector('.sn-font-name')!.textContent?.trim()).toBe(label)
    },
  )

  it('lists the fonts from the Font tool', async () => {
    const { root } = mountRow()
    const font = button(root, 'Font: Inter')
    expect(font.querySelector('.sn-font-name')!.textContent?.trim()).toBe('Inter')
    font.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent)
    expect(items).toEqual(['Inter', 'Georgia'])
  })

  it.each([
    'Number format: General',
    'Currency: ₹',
    'Font: Inter',
    'Text colour',
    'Fill colour',
    'Borders',
    'Alignment',
    'Text wrapping',
  ])('puts a chevron on %s, which opens a menu', (label) => {
    const { root } = mountRow()
    expect(button(root, label).querySelector('.lucide-chevron-down')).not.toBeNull()
  })

  it('shows no More tools button while every group fits', () => {
    const { root } = mountRow()
    expect(button(root, 'More tools')).toBeNull()
  })

  it('moves the groups that do not fit into More tools, in order, and keeps them working', async () => {
    const widths = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.toolGroup ? 100 : 0
      })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('sn-toolbar-tools') ? 450 : 0
    })
    try {
      const { root, handlers } = mountRow()
      await settle()
      const out = [...root.querySelectorAll<HTMLElement>('[data-tool-group].sn-out')].map(
        (g) => g.dataset.toolGroup,
      )
      expect(out).toEqual(['text', 'colour', 'cells', 'insert', 'data'])
      button(root, 'More tools').click()
      await settle()
      const panel = document.querySelector<HTMLElement>('.sn-more')!
      expect(
        [...panel.querySelectorAll<HTMLElement>('[data-tool-group]')].map(
          (g) => g.dataset.toolGroup,
        ),
      ).toEqual(['text', 'colour', 'cells', 'insert', 'data'])
      panel.querySelector<HTMLButtonElement>('button[aria-label="Filter"]')!.click()
      expect(handlers['onUpdate:showSortFilter']).toHaveBeenCalledWith(true)
    } finally {
      widths.mockRestore()
      room.mockRestore()
    }
  })

  it('closes More tools with one Escape and puts focus back on its button', async () => {
    const widths = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.toolGroup ? 100 : 0
      })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('sn-toolbar-tools') ? 450 : 0
    })
    try {
      const { root } = mountRow()
      await settle()
      const trigger = button(root, 'More tools')
      trigger.focus()
      trigger.click()
      await settle()
      await new Promise((resolve) => setTimeout(resolve, 600))
      const focused = requireTestElement(document.activeElement, HTMLElement)
      expect(document.querySelector('.sn-more')?.contains(focused)).toBe(true)

      focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await settle()

      expect(document.querySelector('.sn-more')).toBeNull()
      expect(document.activeElement).toBe(trigger)
    } finally {
      widths.mockRestore()
      room.mockRestore()
    }
  })

  it('keeps an open cell edit through More tools and its format rows, not its other rows (L-92)', async () => {
    const widths = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.toolGroup ? 100 : 0
      })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('sn-toolbar-tools') ? 250 : 0
    })
    const mousedown = (el: Element) => {
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
      el.dispatchEvent(down)
      return down.defaultPrevented
    }
    try {
      const { root } = mountRow()
      await settle()
      const cellEditor = document.createElement('textarea')
      document.body.append(cellEditor)
      cellEditor.focus()
      const more = button(root, 'More tools')
      expect(mousedown(more)).toBe(true)
      expect(cellEditPlace(more, false)).toBe('tools')
      more.click()
      await settle()
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(document.activeElement).toBe(cellEditor)
      const panel = document.querySelector('.sn-more')!
      const fill = panel.querySelector<HTMLElement>('button[aria-label="Fill colour"]')!
      const link = panel.querySelector<HTMLElement>('button[aria-label="Link"]')!
      expect(mousedown(fill)).toBe(true)
      expect(cellEditPlace(fill, true)).toBe('tools')
      expect(mousedown(link)).toBe(false)
      expect(cellEditPlace(link, true)).toBeNull()
    } finally {
      widths.mockRestore()
      room.mockRestore()
    }
  })

  it('opens one size list from More tools, not one per copy of the size group', async () => {
    const widths = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.toolGroup ? 100 : 0
      })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('sn-toolbar-tools') ? 250 : 0
    })
    try {
      const { root } = mountRow({ activeFormat: { fontSize: 14 } })
      await settle()
      button(root, 'More tools').click()
      await settle()
      document.querySelector<HTMLInputElement>('.sn-more input[aria-label="Font size"]')!.click()
      await settle()
      expect(document.querySelectorAll('.sn-font-sizes')).toHaveLength(1)
    } finally {
      widths.mockRestore()
      room.mockRestore()
    }
  })

  it('shows » for More tools', async () => {
    const widths = vi
      .spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.toolGroup ? 100 : 0
      })
    const room = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('sn-toolbar-tools') ? 450 : 0
    })
    try {
      const { root } = mountRow()
      await settle()
      expect(button(root, 'More tools').innerHTML).toMatch(/chevrons-right/)
    } finally {
      widths.mockRestore()
      room.mockRestore()
    }
  })
})
