import { translate as __ } from '@/platform/translation'

import type { ImportNotes } from '../../sync/importWorkbook'

export function importDescription(notes: ImportNotes): string {
  const parts: string[] = []
  const more = notes.unknownCount - notes.unknown.length
  if (notes.unknown.length) {
    const cells = notes.unknown.join(', ')
    parts.push(
      more > 0
        ? __('{0} formulas use functions Sheets does not have and show #NAME?: {1} and {2} more.', [
            notes.unknownCount,
            cells,
            more,
          ])
        : __('Formulas that use functions Sheets does not have show #NAME?: {0}.', [cells]),
    )
  }
  const arrays = notes.arrays ?? []
  const arrayCount = notes.arrayCount ?? arrays.length
  const moreArrays = arrayCount - arrays.length
  if (arrays.length) {
    const cells = arrays.join(', ')
    parts.push(
      moreArrays > 0
        ? __('{0} array formulas Sheets cannot work out keep their last value: {1} and {2} more.', [
            arrayCount,
            cells,
            moreArrays,
          ])
        : __('Array formulas Sheets cannot work out keep their last value: {0}.', [cells]),
    )
  }
  if (notes.renamed.length) {
    const renamed = notes.renamed.map(([from, to]) => `${from} → ${to}`).join(', ')
    parts.push(__('Sheet names that are not allowed were changed: {0}.', [renamed]))
  }
  if (notes.skipped) parts.push(__('{0} cells outside the grid were left out.', [notes.skipped]))
  return parts.join(' ')
}
