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
  tabNames?: string[]
  rows?: number
  current?: string
  cell?: string
  lastRow?: number
  bookTabs?: number
}

export function importResult(where: ImportLocation, file: ImportFileInfo): string {
  const tabs = file.tabNames ?? []
  const current = file.current ?? ''
  switch (where) {
    case 'insert':
      return file.sheets > 1
        ? __('Adds {0} new tabs. Nothing else changes.', [file.sheets])
        : __('Adds a new tab named “{0}”. Nothing else changes.', [tabs[0] ?? file.name])
    case 'replaceBook': {
      const incoming =
        file.sheets > 1 ? __('the file’s {0} sheets', [file.sheets]) : __('the file’s sheet')
      return (file.bookTabs ?? 1) > 1
        ? __('All {0} tabs are replaced by {1}.', [file.bookTabs ?? 0, incoming])
        : __('{0} is replaced by {1}.', [current, incoming])
    }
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
