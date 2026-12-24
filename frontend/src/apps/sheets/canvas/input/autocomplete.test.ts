import { beforeEach, describe, expect, it, vi } from 'vitest'

import { requireTestElement } from '@/platform/testing/dom'
import { setCatalog } from '@/platform/translation/translate'

import { createAutocomplete, type AutocompleteOptions } from './autocomplete.js'
import type { PickRect } from './range-picker.js'

function setup(over: Partial<AutocompleteOptions> = {}) {
  const parent = document.createElement('div')
  const input = document.createElement('textarea')
  parent.appendChild(input)
  document.body.appendChild(parent)
  const shown: (PickRect | null)[] = []
  let suggesting = false
  const picker = {
    showSuggestion: (r: PickRect) => {
      suggesting = true
      shown.push(r)
    },
    dropSuggestion: () => {
      const was = suggesting
      suggesting = false
      return was
    },
    acceptSuggestion: vi.fn(),
  }
  const onInput = vi.fn()
  const cells = { '0,0': '10', '1,0': '20' } satisfies Record<string, string>
  const ac = createAutocomplete({
    parent,
    input,
    picker,
    activeCell: () => ({ r: 2, c: 0 }),
    displayAt: (r, c) => cells[`${r},${c}`],
    sheetNames: () => ['Summary', 'Sales'],
    crossSheetName: () => null,
    onInput,
    render: () => {},
    ...over,
  })
  const type = (value: string) => {
    input.value = value
    input.setSelectionRange(value.length, value.length)
    ac.update(value, value.length)
  }
  const key = (k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, cancelable: true })
    return ac.handleKey(e)
  }
  const popup = () => requireTestElement(parent.querySelector('div'), HTMLDivElement)
  return { ac, input, type, key, popup, picker, shown, onInput }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('autocomplete', () => {
  it('lists matching functions, then matching sheets', () => {
    const { ac, type } = setup()
    type('=SU')
    const names = ac.items.map((i) => i.name)
    expect(names).toContain('SUM')
    expect(names.every((n) => n.toUpperCase().startsWith('SU'))).toBe(true)
    expect(ac.items.some((i) => i.kind === 'sheet' && i.name === 'Summary')).toBe(true)
  })

  it('shows a sheet name as text, since anyone who can edit the sheet chose it', () => {
    const name = 'Su<img src=x onerror=alert(1)>'
    const { popup, type } = setup({ sheetNames: () => [name] })
    type('=SU')
    expect(popup().textContent).toContain(name)
    expect(popup().querySelector('img')).toBeNull()
  })

  it('rounds the sheet badge with a frappe-ui radius', () => {
    const { popup, type } = setup()
    type('=Sal')
    const badge = [...popup().querySelectorAll('span')].find((s) => s.textContent === 'sheet')
    expect(badge?.style.borderRadius).toBe('var(--radius-1)')
  })

  it('draws the list with frappe-ui tokens only', () => {
    const { popup, type } = setup()
    type('=Sal')
    expect(popup().style.boxShadow).toBe('var(--elevation-lg)')
    expect(popup().outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
  })

  it('ranks the common functions first for a short prefix, hiding none', () => {
    const { ac, type } = setup()
    type('=SU')
    const fns = ac.items.filter((i) => i.kind === 'fn').map((i) => i.name)
    expect(fns).toEqual(['SUM', 'SUMIF', 'SUMIFS', 'SUMPRODUCT', 'SUBSTITUTE'])
    type('=C')
    expect(ac.items[0]?.name).toBe('COUNT')
    type('=SUMIF')
    expect(ac.items.map((i) => i.name)).toEqual(['SUMIF', 'SUMIFS'])
  })

  it('Tab accepts a function with () and the caret inside', () => {
    const { ac, input, type, key, onInput } = setup()
    type('=SUMI')
    expect(ac.items[0]?.name).toBe('SUMIF')
    expect(key('Tab')).toBe(true)
    expect(input.value).toBe('=SUMIF()')
    expect(input.selectionStart).toBe(7)
    expect(onInput).toHaveBeenLastCalledWith('=SUMIF()')
  })

  it('Down moves the highlight; keys pass through when nothing is listed', () => {
    const { type, key } = setup()
    type('=1+')
    expect(key('ArrowDown')).toBe(false)
    type('=SU')
    expect(key('ArrowDown')).toBe(true)
  })

  it('suggests the numbers above for an empty SUM argument, accepted on Tab only', () => {
    const { ac, input, type, key, picker, shown } = setup()
    type('=SUM(')
    expect(ac.items).toEqual([
      { kind: 'range', name: 'A1:A2', rect: { r0: 0, c0: 0, r1: 1, c1: 0 } },
    ])
    expect(shown).toHaveLength(1)
    expect(key('Enter')).toBe(false)
    expect(key('Tab')).toBe(true)
    expect(input.value).toBe('=SUM(A1:A2')
    expect(picker.acceptSuggestion).toHaveBeenCalledWith({ r0: 0, c0: 0, r1: 1, c1: 0 })
  })

  it('translates the Tab to fill range hint', () => {
    setCatalog({ 'Tab to fill range': 'Tab pour remplir la plage' })
    try {
      const { popup, type } = setup()
      type('=SUM(')
      expect(popup().textContent).toContain('Tab pour remplir la plage')
      expect(popup().textContent).not.toContain('Tab to fill range')
    } finally {
      setCatalog({})
    }
  })

  it('keeps function argument hints in English, like the function names', () => {
    setCatalog({ '(number1, ...)': '(nombre1, ...)' })
    try {
      const { popup, type } = setup()
      type('=SU')
      expect(popup().textContent).toContain('SUM(number1, ...)')
      expect(popup().textContent).not.toContain('nombre1')
    } finally {
      setCatalog({})
    }
  })

  it('shows parameter help inside a call, without capturing keys', () => {
    const { ac, type, key, popup } = setup()
    type('=IF(A1>2,')
    expect(ac.items).toHaveLength(0)
    expect(popup().textContent).toContain('IF(')
    expect(key('Enter')).toBe(false)
  })

  it('Escape hides the popup', () => {
    const { ac, type, key, popup } = setup()
    type('=SU')
    expect(key('Escape')).toBe(true)
    expect(ac.items).toHaveLength(0)
    expect(popup().style.display).toBe('none')
  })
})
