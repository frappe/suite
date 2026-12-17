import { describe, expect, it, vi } from 'vitest'

import {
  buildAlignOptions,
  buildCurrencyOptions,
  buildFontFamilyOptions,
  buildNumberFormatOptions,
  buildTextWrapOptions,
} from './toolbar.config.js'

type Item = { label: string; selected?: boolean; onClick: (...args: unknown[]) => void }
type Group = { group: string; options: Item[] }

const marked = (items: Item[]) => items.flatMap((it) => (it.selected ? [it.label] : []))
const markedIn = (groups: Group[]) => groups.flatMap((g) => marked(g.options))

describe('the Alignment menu', () => {
  it('marks the horizontal and vertical alignment the cell has', () => {
    const groups = buildAlignOptions({
      setAlign: vi.fn(),
      setValign: vi.fn(),
      align: 'left',
      valign: 'top',
    })
    expect(markedIn(groups)).toEqual(['Left', 'Top'])
  })

  it('marks nothing when the cells differ', () => {
    const groups = buildAlignOptions({ setAlign: vi.fn(), setValign: vi.fn() })
    expect(markedIn(groups)).toEqual([])
  })

  it('still applies the option that is clicked', () => {
    const setAlign = vi.fn()
    const setValign = vi.fn()
    const groups = buildAlignOptions({ setAlign, setValign, align: 'left', valign: 'top' })
    groups[0]!.options[1]!.onClick()
    groups[1]!.options[2]!.onClick()
    expect(setAlign).toHaveBeenCalledWith('center')
    expect(setValign).toHaveBeenCalledWith('bottom')
  })
})

describe('the Text wrapping menu', () => {
  it.each([
    ['overflow', 'Overflow'],
    ['clip', 'Clip'],
    ['wrap', 'Wrap'],
  ])('marks %s', (wrap, label) => {
    expect(marked(buildTextWrapOptions({ setTextWrap: vi.fn(), wrap }))).toEqual([label])
  })

  it('marks nothing when the cells differ, and applies the option that is clicked', () => {
    const setTextWrap = vi.fn()
    const items = buildTextWrapOptions({ setTextWrap, wrap: null })
    expect(marked(items)).toEqual([])
    items[1]!.onClick()
    expect(setTextWrap).toHaveBeenCalledWith('clip')
  })
})

describe('the Number format menu', () => {
  const groups = [
    {
      group: 'General',
      options: [
        { label: 'General', value: '' },
        { label: 'Plain text', value: 'text' },
      ],
    },
    { group: 'Number', options: [{ label: 'Percent', value: 'percentage' }] },
  ]

  it('marks General on a cell with no number format', () => {
    const items = buildNumberFormatOptions(groups, {
      current: '',
      choose: vi.fn(),
      openCustom: vi.fn(),
    })
    expect(markedIn(items)).toEqual(['General'])
  })

  it('marks the format the cell has, and nothing when the cells differ', () => {
    const opts = { choose: vi.fn(), openCustom: vi.fn() }
    expect(markedIn(buildNumberFormatOptions(groups, { ...opts, current: 'percentage' }))).toEqual([
      'Percent',
    ])
    expect(markedIn(buildNumberFormatOptions(groups, { ...opts, current: null }))).toEqual([])
  })

  it('applies the option that is clicked, and keeps Custom format… last', () => {
    const choose = vi.fn()
    const openCustom = vi.fn()
    const items = buildNumberFormatOptions(groups, { current: '', choose, openCustom })
    items[1]!.options[0]!.onClick()
    items.at(-1)!.options[0]!.onClick()
    expect(choose).toHaveBeenCalledWith('percentage')
    expect(openCustom).toHaveBeenCalled()
  })
})

describe('the Currency menu', () => {
  const picks = [
    { code: 'USD', label: 'USD ($)' },
    { code: 'JPY', label: 'JPY (¥)' },
  ]

  it('marks the currency the cell has, and nothing on a plain number', () => {
    expect(
      marked(buildCurrencyOptions(picks, { current: 'currency:JPY:0', choose: vi.fn() })),
    ).toEqual(['JPY (¥)'])
    expect(marked(buildCurrencyOptions(picks, { current: '', choose: vi.fn() }))).toEqual([])
  })

  it('applies the currency that is clicked', () => {
    const choose = vi.fn()
    buildCurrencyOptions(picks, { current: null, choose })[0]!.onClick()
    expect(choose).toHaveBeenCalledWith('currency:USD:2')
  })
})

describe('the Font menu', () => {
  const options = [
    { label: 'Inter', value: 'inter' },
    { label: 'Georgia', value: 'serif' },
  ]

  it('marks the font the cell has', () => {
    const items = buildFontFamilyOptions(options, {
      label: 'Georgia',
      own: null,
      marked: true,
      setFontFamily: vi.fn(),
    })
    expect(marked(items)).toEqual(['Georgia'])
  })

  it('marks nothing when the cells differ', () => {
    const items = buildFontFamilyOptions(options, {
      label: 'Georgia',
      own: 'Lato',
      marked: false,
      setFontFamily: vi.fn(),
    })
    expect(items.map((it) => it.label)).toEqual(['Lato', 'Inter', 'Georgia'])
    expect(marked(items)).toEqual([])
  })

  it('applies the font that is clicked', () => {
    const setFontFamily = vi.fn()
    const items = buildFontFamilyOptions(options, {
      label: 'Inter',
      own: null,
      marked: true,
      setFontFamily,
    })
    items[1]!.onClick()
    expect(setFontFamily).toHaveBeenCalledWith('serif')
  })
})
