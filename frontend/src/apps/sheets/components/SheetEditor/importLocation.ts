import { translate as __ } from '@/platform/translation'

export type ImportLocation = 'insert' | 'replaceBook' | 'replaceTab' | 'append' | 'atCell'

export const DEFAULT_LOCATION: ImportLocation = 'insert'

const ONE_SHEET_ONLY: ReadonlySet<ImportLocation> = new Set(['replaceTab', 'append', 'atCell'])

export function isOneSheetOnly(where: ImportLocation): boolean {
  return ONE_SHEET_ONLY.has(where)
}

export function replaces(where: ImportLocation): boolean {
  return where === 'replaceBook' || where === 'replaceTab'
}

export function pastes(where: ImportLocation): boolean {
  return where === 'append' || where === 'atCell'
}

export function importLocations(sheets: number) {
  const choices: { value: ImportLocation; label: string }[] = [
    { value: 'insert', label: __('Insert new sheet(s)') },
    { value: 'replaceBook', label: __('Replace spreadsheet') },
    { value: 'replaceTab', label: __('Replace current sheet') },
    { value: 'append', label: __('Append to current sheet') },
    { value: 'atCell', label: __('Replace data at selected cell') },
  ]
  return choices.map((choice) => ({
    ...choice,
    disabled: sheets > 1 && isOneSheetOnly(choice.value),
  }))
}

export type ImportFileInfo = {
  name: string
  sheets: number
  insertTabs?: string[]
  fillsBlank?: boolean
  rows?: number
  current?: string
  cell?: string
  lastRow?: number
  bookTabs?: number
}

export function importResult(where: ImportLocation, file: ImportFileInfo): string {
  const tabs = file.insertTabs ?? []
  const current = file.current ?? ''
  switch (where) {
    case 'insert':
      if (file.fillsBlank)
        return tabs.length > 1
          ? __('Fills the empty sheet “{0}” and adds {1} new tabs.', [tabs[0], tabs.length - 1])
          : __('Fills the empty sheet “{0}” with the file.', [tabs[0]])
      return tabs.length > 1
        ? __('Adds {0} new tabs. Nothing else changes.', [tabs.length])
        : __('Adds a new tab named “{0}”. Nothing else changes.', [tabs[0] ?? file.name])
    case 'replaceBook':
      if ((file.bookTabs ?? 1) > 1)
        return file.sheets > 1
          ? __('All {0} tabs are replaced by the file’s {1} sheets.', [
              file.bookTabs ?? 0,
              file.sheets,
            ])
          : __('All {0} tabs are replaced by the file’s sheet.', [file.bookTabs ?? 0])
      return file.sheets > 1
        ? __('{0} is replaced by the file’s {1} sheets.', [current, file.sheets])
        : __('{0} is replaced by the file’s sheet.', [current])
    case 'replaceTab':
      return __('{0} is cleared and filled from the file.', [current])
    case 'append':
      return file.lastRow
        ? __('Adds the rows below row {0} of {1}.', [file.lastRow, current])
        : __('Adds the rows at the top of {0}.', [current])
    case 'atCell':
      return __('Writes the data starting at {0} of {1}.', [file.cell ?? 'A1', current])
  }
}
