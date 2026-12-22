import { describe, expect, it, vi } from 'vitest'

// @ts-expect-error — plain JS config factory, no type declarations.
import { buildMenuBar, phoneMenuItems } from './menubar.config.js'

type Option = {
  label: string
  icon?: string
  onClick?: () => void
  submenu?: Entry[]
  disabled?: boolean
}
type Group = { group: string; options: Option[] }
type Entry = Option | Group
type Menu = { key: string; label: string; options: Entry[] }

const handed = (name: string, fn: () => void) => [{ label: `${name} option`, onClick: fn }]

function actions(overrides: Record<string, unknown> = {}) {
  const fns = Object.fromEntries(
    [
      'undo',
      'redo',
      'openFindReplace',
      'pasteSpecial',
      'clearContents',
      'deleteRows',
      'deleteCols',
      'moveColLeft',
      'moveColRight',
      'zoomIn',
      'zoomOut',
      'resetZoom',
      'freezeRows',
      'freezeCols',
      'unfreezeRows',
      'unfreezeCols',
      'hideRows',
      'hideCols',
      'unhideAllRows',
      'unhideAllCols',
      'toggleShowFormulas',
      'toggleGridlines',
      'toggleNotes',
      'openShortcuts',
      'insertRowAbove',
      'insertRowBelow',
      'insertRows',
      'insertColLeft',
      'insertColRight',
      'insertCols',
      'insertChart',
      'insertPivot',
      'insertSlicer',
      'insertLink',
      'insertCheckbox',
      'insertDropdown',
      'insertNote',
      'numberFormat',
      'adjustDecimals',
      'toggleFormat',
      'toggleMerge',
      'autoFitRows',
      'autoFitCols',
      'openConditionalFormat',
      'toggleFormatPainter',
      'clearFormatting',
      'sortColumn',
      'toggleFilter',
      'openValidation',
      'openNamedRanges',
      'splitText',
      'smartFill',
      'protectRange',
      'unprotectRange',
      'askAi',
      'numberFormats',
      'currencies',
      'fonts',
      'align',
      'wrap',
      'borders',
      'importCSV',
      'importXLSX',
      'downloadCSV',
      'downloadXLSX',
      'print',
      'openAiSettings',
      'makeCopy',
      'rename',
      'star',
      'openVersions',
      'trash',
    ].map((name) => [name, vi.fn()]),
  )
  return {
    fns,
    args: {
      ...fns,
      mayEdit: true,
      readOnly: false,
      file: {
        copy: [{ label: 'Make a copy', onClick: fns.makeCopy }],
        document: [
          { label: 'Rename', onClick: fns.rename },
          { label: 'Star', onClick: fns.star },
          { label: 'Version history', onClick: fns.openVersions },
        ],
        remove: [{ label: 'Move to trash', onClick: fns.trash }],
      },
      canUndo: true,
      canRedo: true,
      canPaste: true,
      frozenRows: 1,
      frozenCols: 1,
      hasHiddenRows: true,
      hasHiddenCols: true,
      showFormulas: false,
      notesCount: 2,
      filterOn: false,
      numberFormatOptions: handed('Number', fns.numberFormats),
      currencyOptions: handed('Currency', fns.currencies),
      fontFamilyOptions: handed('Font', fns.fonts),
      alignOptions: handed('Align', fns.align),
      wrapOptions: handed('Wrap', fns.wrap),
      borderOptions: handed('Borders', fns.borders),
      ...overrides,
    },
  }
}

function items(entries: Entry[]): Option[] {
  return entries.flatMap((e) => {
    if ('group' in e) return items(e.options)
    return [e, ...(e.submenu ? items(e.submenu) : [])]
  })
}
const labels = (menu: Menu) => items(menu.options).map((o) => o.label)
const menu = (menus: Menu[], label: string) => menus.find((m) => m.label === label)!
const keys = (menus: Menu[]) => menus.map((m) => m.key)

describe('buildMenuBar', () => {
  it('builds File, Edit, View, Insert, Format and Data, in that order', () => {
    const menus: Menu[] = buildMenuBar(actions().args)
    expect(menus.map((m) => m.label)).toEqual(['File', 'Edit', 'View', 'Insert', 'Format', 'Data'])
    expect(keys(menus)).toEqual(['file', 'edit', 'view', 'insert', 'format', 'data'])
  })

  it('lists the file actions in groups, in the order Google Sheets and Excel use', () => {
    const file = menu(buildMenuBar(actions().args), 'File')
    const groups = file.options.map((g) =>
      'group' in g
        ? g.options.map((o) => [o.label, ...items(o.submenu ?? []).map((s) => s.label)])
        : [],
    )
    expect(groups).toEqual([
      [['Make a copy']],
      [
        ['Import', 'CSV', 'XLSX'],
        ['Download', 'CSV', 'XLSX'],
        ['Print', 'This sheet', 'All sheets'],
      ],
      [['Rename'], ['Star'], ['Version history']],
      [['AI settings']],
      [['Move to trash']],
    ])
  })

  it('downloads and prints what the old … menu exported and printed', () => {
    const { fns, args } = actions()
    const options = items(menu(buildMenuBar(args), 'File').options)
    const under = (parent: string, label: string) =>
      items(options.find((o) => o.label === parent)!.submenu!).find((o) => o.label === label)!
    under('Download', 'CSV').onClick!()
    under('Download', 'XLSX').onClick!()
    under('Print', 'This sheet').onClick!()
    under('Print', 'All sheets').onClick!()
    expect(fns.downloadCSV).toHaveBeenCalledOnce()
    expect(fns.downloadXLSX).toHaveBeenCalledOnce()
    expect(fns.print.mock.calls).toEqual([['sheet'], ['all']])
    expect(options.map((o) => o.label).filter((l) => /export/i.test(l))).toEqual([])
  })

  it('offers both date orders with the one in use chosen, only to people who may edit', () => {
    const setDayFirst = vi.fn()
    const { args } = actions({ setDayFirst, isDayFirst: true })
    const order = items(menu(buildMenuBar(args), 'File').options).find(
      (o) => o.label === 'Date order',
    )!
    expect(order.submenu).toMatchObject([
      { label: 'Day first (31/12/2026)', selected: true },
      { label: 'Month first (12/31/2026)', selected: false },
    ])
    for (const o of items(order.submenu!)) o.onClick!()
    expect(setDayFirst.mock.calls).toEqual([[true], [false]])
    const viewer = buildMenuBar({ ...args, mayEdit: false })
    expect(labels(menu(viewer, 'File'))).not.toContain('Date order')
  })

  it('leaves AI settings out for people who may not configure it', () => {
    const file = menu(buildMenuBar(actions({ openAiSettings: null }).args), 'File')
    expect(labels(file)).not.toContain('AI settings')
  })

  it('reaches every action it is given, each labelled in words', () => {
    const { fns, args } = actions()
    const menus: Menu[] = buildMenuBar(args)
    for (const m of menus) {
      for (const option of items(m.options)) {
        expect(option.label).toMatch(/[A-Za-z]{2}/)
        option.onClick?.()
      }
    }
    const missed = Object.entries(fns)
      .filter(([, fn]) => fn.mock.calls.length === 0)
      .map(([name]) => name)
    expect(missed).toEqual([])
  })

  it('keeps what the old toolbar, its … menu and the right-click menu offered', () => {
    const all = buildMenuBar(actions().args).flatMap(labels)
    for (const label of [
      'Underline',
      'Strikethrough',
      'Font',
      'Thousands separator',
      'Wrapping',
      'Format painter',
      'Clear formatting',
      'Conditional formatting…',
      'Link…',
      'Merge cells',
      'Create a filter',
      'Smart Fill',
      'Borders',
      'Zoom in',
      'Pivot table…',
      'Chart…',
      'Named ranges…',
      'Ask AI…',
      'Keyboard shortcuts',
      'Notes (2)',
      'Row above',
      'Column right',
      'Delete rows',
      'Move column left',
      'Fit column width',
      'Hide rows',
      'Unhide all columns',
      'Freeze',
      'Unfreeze rows',
      'Paste special',
      'Data validation…',
      'Protect range',
      'Remove protection',
      'Split text to columns',
      'Slicer',
    ])
      expect(all).toContain(label)
  })

  it('groups the asked-for actions under their menus', () => {
    const menus: Menu[] = buildMenuBar(actions().args)
    expect(labels(menu(menus, 'Edit'))).toEqual(
      expect.arrayContaining(['Undo', 'Redo', 'Find and replace', 'Clear contents']),
    )
    expect(labels(menu(menus, 'View'))).toEqual(
      expect.arrayContaining(['Zoom in', 'Zoom out', 'Freeze']),
    )
    expect(labels(menu(menus, 'Insert'))).toEqual(
      expect.arrayContaining([
        'Row above',
        'Column left',
        'Chart…',
        'Pivot table…',
        'Slicer',
        'Link…',
        'Checkbox',
        'Dropdown',
      ]),
    )
    expect(labels(menu(menus, 'Format'))).toEqual(
      expect.arrayContaining([
        'Number',
        'Font',
        'Alignment',
        'Wrapping',
        'Merge cells',
        'Borders',
        'Conditional formatting…',
        'Clear formatting',
      ]),
    )
    expect(labels(menu(menus, 'Data'))).toEqual(
      expect.arrayContaining([
        'Sort and filter this column',
        'Create a filter',
        'Data validation…',
        'Named ranges…',
        'Split text to columns',
        'Smart Fill',
        'Protect range',
      ]),
    )
  })

  it('leaves viewers only what reads the sheet', () => {
    const menus: Menu[] = buildMenuBar(
      actions({
        mayEdit: false,
        readOnly: true,
        file: { copy: [{ label: 'Make a copy' }], document: [{ label: 'Star' }], remove: [] },
      }).args,
    )
    expect(menus.map((m) => m.label)).toEqual(['File', 'Edit', 'View'])
    expect(labels(menu(menus, 'File'))).toEqual([
      'Make a copy',
      'Download',
      'CSV',
      'XLSX',
      'Print',
      'This sheet',
      'All sheets',
      'Star',
      'AI settings',
    ])
    expect(labels(menu(menus, 'Edit'))).toEqual(['Find'])
    expect(labels(menu(menus, 'View'))).toEqual([
      'Zoom in',
      'Zoom out',
      'Reset zoom',
      'Show formulas',
      'Notes (2)',
      'Keyboard shortcuts',
    ])
  })

  it('keeps every menu in place while edit access is still being set up', () => {
    const editor: Menu[] = buildMenuBar(actions().args)
    const loading: Menu[] = buildMenuBar(actions({ readOnly: true }).args)
    expect(keys(loading)).toEqual(keys(editor))
    for (const m of loading) expect(labels(m)).toEqual(labels(menu(editor, m.label)))
    const all = loading.flatMap((m) => items(m.options))
    const named = (label: string) => all.find((o) => o.label === label)!
    for (const label of ['Bold', 'Sort range…', 'Row above', 'Undo', 'Import'])
      expect(named(label).disabled).toBe(true)
    for (const label of ['Find and replace', 'Zoom in', 'Download', 'Print', 'Make a copy'])
      expect(named(label).disabled).toBeFalsy()
  })

  it('holds a write item picked while the sheet opens and runs it once open', () => {
    const waiting: (() => unknown)[] = []
    const holdEdit = vi.fn(
      (run: (...a: unknown[]) => unknown) =>
        (...args: unknown[]) =>
          void waiting.push(() => run(...args)),
    )
    const { fns, args } = actions({ holdEdit })
    const all = buildMenuBar(args).flatMap((m: Menu) => items(m.options))
    const named = (label: string) => all.find((o: Option) => o.label === label)!
    named('Bold').onClick!()
    named('Number option').onClick!()
    named('Zoom in').onClick!()
    expect(fns.toggleFormat).not.toHaveBeenCalled()
    expect(fns.numberFormats).not.toHaveBeenCalled()
    expect(fns.zoomIn).toHaveBeenCalledOnce()
    for (const run of waiting) run()
    expect(fns.toggleFormat).toHaveBeenCalledOnce()
    expect(fns.numberFormats).toHaveBeenCalledOnce()
    expect(named('Bold').disabled).toBeFalsy()
  })

  it('lists each currency once under Format', () => {
    const numberFormats = [
      { group: 'Number', options: [{ label: 'Decimal', onClick: vi.fn() }] },
      { group: 'Currency', options: [{ label: 'USD ($)', onClick: vi.fn() }] },
    ]
    const { args } = actions({
      numberFormatOptions: numberFormats,
      currencyOptions: [{ label: 'USD ($)', onClick: vi.fn() }],
    })
    const format = labels(menu(buildMenuBar(args), 'Format'))
    expect(format.filter((l) => l === 'USD ($)')).toHaveLength(1)
    expect(format).toContain('Decimal')
  })

  it('disables what cannot run yet and drops what is not there', () => {
    const menus: Menu[] = buildMenuBar(
      actions({
        canUndo: false,
        canPaste: false,
        frozenRows: 0,
        hasHiddenRows: false,
        askAi: null,
        filterOn: true,
      }).args,
    )
    const all = menus.flatMap((m) => items(m.options))
    const named = (label: string) => all.find((o) => o.label === label)
    expect(named('Undo')!.disabled).toBe(true)
    expect(named('Redo')!.disabled).toBe(false)
    expect(named('Paste special')!.disabled).toBe(true)
    expect(named('Unfreeze rows')!.disabled).toBe(true)
    expect(named('Unhide all rows')).toBeUndefined()
    expect(named('Ask AI…')).toBeUndefined()
    expect(named('Cell history')).toBeUndefined()
    expect(named('Remove filter')).toBeDefined()
  })
})

describe('phoneMenuItems', () => {
  it('hands the phone ⋯ menu the menu bar items Download, Print and Find, as a viewer has them', () => {
    const { fns, args } = actions({ mayEdit: false, readOnly: true })
    const menus: Menu[] = buildMenuBar(args)
    const phone: Option[] = phoneMenuItems(menus)

    expect(phone.map((o) => o.label)).toEqual(['Download', 'Print', 'Find'])
    expect(phone[0]).toBe(items(menu(menus, 'File').options).find((o) => o.label === 'Download'))
    expect(phone[1]).toBe(items(menu(menus, 'File').options).find((o) => o.label === 'Print'))
    expect(phone[2]).toBe(items(menu(menus, 'Edit').options).find((o) => o.label === 'Find'))
    expect(items(phone[0].submenu!).map((o) => o.label)).toEqual(['CSV', 'XLSX'])

    for (const option of items(phone)) option.onClick?.()
    expect(fns.downloadCSV).toHaveBeenCalledOnce()
    expect(fns.downloadXLSX).toHaveBeenCalledOnce()
    expect(fns.print.mock.calls).toEqual([['sheet'], ['all']])
    expect(fns.openFindReplace).toHaveBeenCalledOnce()
  })
})
