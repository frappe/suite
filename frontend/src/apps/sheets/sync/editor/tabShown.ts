import type { HeldObject } from '../steps'
import type { SharedWorkbook } from '../workbook'
import type { TabShown } from './messages'

export function tabShown(
  workbook: SharedWorkbook,
  id: string,
  isRestyled: boolean,
): TabShown | null {
  const look = workbook.looks(id)
  if (!look) return null
  const { cells, rows, cols } = look
  const extent: HeldObject = [`${id}/extent`, 'extent', workbook.shownExtent(id)]
  const objects = [...workbook.objects(id).filter(([, type]) => type !== 'extent'), extent]
  return { id, objects, rows, cols, looks: isRestyled ? [...cells] : null }
}
