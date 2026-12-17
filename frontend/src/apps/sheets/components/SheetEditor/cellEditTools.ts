import type { CellEditPlace } from '../../canvas/types.js'

export const CELL_EDIT_TOOLS = 'data-cell-edit-tools'
const POPUP = '[data-reka-popper-content-wrapper]'

export const cellEditMark = (keeps: boolean) => ({ [CELL_EDIT_TOOLS]: keeps ? 'on' : 'off' })

export function cellEditPlace(next: Element, held: boolean): CellEditPlace {
  const inPopup = !!next.closest(POPUP)
  const mark = next.closest(`[${CELL_EDIT_TOOLS}]`)
  if (mark) {
    if (mark.getAttribute(CELL_EDIT_TOOLS) !== 'on') return null
    return inPopup ? 'popup' : 'tools'
  }
  return held && inPopup ? 'popup' : null
}
