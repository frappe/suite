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
