import type { CellEditPlace } from '../../canvas/types.js'

const CELL_EDIT_TOOLS = 'data-cell-edit-tools'
const POPUP = '[data-reka-popper-content-wrapper]'

export const cellEditMark = (keeps: boolean) => ({ [CELL_EDIT_TOOLS]: keeps ? 'on' : 'off' })

export function cellEditPlace(next: Element, held: boolean): CellEditPlace {
  const mark = next.closest(`[${CELL_EDIT_TOOLS}]`)
  if (mark) return mark.getAttribute(CELL_EDIT_TOOLS) === 'on' ? 'tools' : null
  return held && next.closest(POPUP) ? 'popup' : null
}
