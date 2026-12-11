import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

import FilterPanel from './FilterPanel.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Checkbox')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/FormControl')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TabButtons')),
}))

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

type Spec = { operator: string; value?: string; values?: string[] }

async function mountPanel(allValues = ['At risk', 'Behind', 'On track'], spec: Spec | null = null) {
  const root = document.createElement('div')
  document.body.append(root)
  const on = { onApply: vi.fn(), onClear: vi.fn(), onClose: vi.fn(), onSort: vi.fn() }
  const app = createApp({
    setup: () => () => h(FilterPanel, { col: 7, allValues, spec, ...on }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  await settle()
  const panel = root.querySelector<HTMLElement>('.sn-filter-panel')!
  const button = (text: string) =>
    [...panel.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === text,
    )
  const row = (text: string) =>
    [...panel.querySelectorAll<HTMLElement>('.sn-fp-check')].find((r) =>
      r.textContent?.includes(text),
    )!
  const box = (text: string) => row(text).querySelector<HTMLInputElement>('input')!
  return { panel, button, row, box, ...on }
}

const key = async (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  await settle()
}

describe('FilterPanel', () => {
  it('reads top to bottom: sorts, divider, mode tabs, search, select all, values', async () => {
    const { panel } = await mountPanel()
    const order = [
      ...panel.querySelectorAll(
        '.sn-fp-sort, .sn-fp-divider, [role="radiogroup"], input[type="text"], .sn-fp-check',
      ),
    ].map((el) =>
      el.matches('.sn-fp-sort')
        ? el.textContent?.trim()
        : el.matches('.sn-fp-divider')
          ? '—'
          : el.matches('[role="radiogroup"]')
            ? [...el.querySelectorAll('[role="radio"]')].map((r) => r.textContent?.trim()).join('|')
            : el.matches('input')
              ? 'search'
              : [...el.querySelectorAll('span')].map((s) => s.textContent?.trim()).join(' '),
    )
    expect(order).toEqual([
      'Sort A → Z',
      'Sort Z → A',
      '—',
      'By values|By condition',
      'search',
      'Select all 3',
      'At risk',
      'Behind',
      'On track',
    ])
  })

  it('ends with Clear filter on the left and a solid Apply on the right, and no Close', async () => {
    const { panel, button } = await mountPanel()
    const footer = [...panel.querySelectorAll('.sn-fp-actions button')].map((b) =>
      b.textContent?.trim(),
    )
    expect(footer).toEqual(['Clear filter', 'Apply'])
    expect(button('Close')).toBeUndefined()
  })

  it('sorts from the top rows', async () => {
    const m = await mountPanel()
    m.button('Sort Z → A')!.click()
    expect(m.onSort).toHaveBeenCalledWith('desc')
  })

  it('applies only the ticked values', async () => {
    const m = await mountPanel()
    m.box('Behind').click()
    await settle()
    m.button('Apply')!.click()
    expect(m.onApply).toHaveBeenCalledWith({ operator: 'inSet', values: ['At risk', 'On track'] })
  })

  it('Select all ticks or unticks every shown value', async () => {
    const m = await mountPanel()
    m.box('Select all').click()
    await settle()
    expect(m.box('At risk').checked).toBe(false)
    m.box('Select all').click()
    await settle()
    m.button('Apply')!.click()
    expect(m.onApply).toHaveBeenCalledWith(null)
  })

  it('clears the filter from the footer', async () => {
    const m = await mountPanel(['A', 'B'], { operator: 'inSet', values: ['A'] })
    m.button('Clear filter')!.click()
    expect(m.onClear).toHaveBeenCalledTimes(1)
    expect(m.onApply).not.toHaveBeenCalled()
  })

  it('closes on Escape without applying', async () => {
    const m = await mountPanel()
    m.box('Behind').click()
    await settle()
    await key(m.box('At risk'), 'Escape')
    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(m.onApply).not.toHaveBeenCalled()
  })

  it('closes on a click outside without applying', async () => {
    const m = await mountPanel()
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(m.onClose).toHaveBeenCalledTimes(1)
    expect(m.onApply).not.toHaveBeenCalled()
  })

  it('moves through the rows with the arrow keys and ticks with Enter', async () => {
    const m = await mountPanel()
    m.panel.querySelector<HTMLInputElement>('input[type="text"]')!.focus()
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(m.box('Select all'))
    await key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(m.box('At risk'))
    await key(document.activeElement!, 'Enter')
    expect(m.box('At risk').checked).toBe(false)
    await key(document.activeElement!, 'ArrowUp')
    await key(document.activeElement!, 'ArrowUp')
    expect(document.activeElement?.matches('input[type="text"]')).toBe(true)
  })

  it('gives focus back to where it was when it closes', async () => {
    const grid = document.createElement('canvas')
    grid.tabIndex = 0
    document.body.append(grid)
    grid.focus()
    const m = await mountPanel()
    expect(m.panel.contains(document.activeElement)).toBe(true)
    cleanup?.()
    cleanup = undefined
    expect(document.activeElement).toBe(grid)
    grid.remove()
  })

  it('leaves Select all unticked when the search matches nothing', async () => {
    const m = await mountPanel()
    const search = m.panel.querySelector<HTMLInputElement>('input[type="text"]')!
    search.value = 'zzz'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    expect(m.box('Select all').checked).toBe(false)
  })

  it('leaves the arrow keys alone on controls that are not rows', async () => {
    const m = await mountPanel()
    const apply = m.button('Apply')!
    apply.focus()
    await key(apply, 'ArrowUp')
    expect(document.activeElement).toBe(apply)
  })

  it('applies on Enter in the search box', async () => {
    const m = await mountPanel()
    const search = m.panel.querySelector<HTMLInputElement>('input[type="text"]')!
    search.focus()
    await key(search, 'Enter')
    expect(m.onApply).toHaveBeenCalledWith(null)
  })
})
