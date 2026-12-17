import { nextTick } from 'vue'

import type { Grid } from '../../canvas/types'
import type { PresentUser } from '../../collab/presence'

export async function jumpToPerson(
  person: Pick<PresentUser, 'sub_sheet' | 'cell'> | undefined,
  to: {
    currentSheet: () => string
    sheetNames: () => string[]
    openSheet: (name: string) => void
    getGrid: () => Pick<Grid, 'reveal'> | null | undefined
  },
): Promise<boolean> {
  const sheet = person?.sub_sheet
  if (!sheet || !to.sheetNames().includes(sheet)) return false
  if (sheet !== to.currentSheet()) {
    to.openSheet(sheet)
    await nextTick()
  }
  if (person.cell) to.getGrid()?.reveal(person.cell.row, person.cell.col)
  return true
}
