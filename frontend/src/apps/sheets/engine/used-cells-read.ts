import type { WorkbookClient } from '../core/client'
import { MAX_VIEWPORT_CELLS } from '../core/limits'
import { parseSparkline } from './sparkline.js'

export interface UsedCellsRead {
  inputs: string[][]
  displays: string[][]
  numFmts: string[][]
}

function place(grid: string[][], r: number, c: number, value: string) {
  const row = (grid[r] ??= [])
  row[c] = value
}

export async function readUsedCells(
  client: Pick<WorkbookClient, 'usedCells' | 'readCells'>,
  sheet: string,
  {
    dayFirst = false,
    beforeChunk = () => {},
  }: { dayFirst?: boolean; beforeChunk?: () => void } = {},
): Promise<UsedCellsRead> {
  const read: UsedCellsRead = { inputs: [], displays: [], numFmts: [] }
  const { cells: used } = await client.usedCells({ sheet })
  const chunk = 2 * MAX_VIEWPORT_CELLS
  for (let i = 0; i < used.length; i += chunk) {
    beforeChunk()
    const places: { row: number; col: number }[] = []
    for (let k = i; k < Math.min(used.length, i + chunk); k += 2)
      places.push({ row: used[k]!, col: used[k + 1]! })
    const { cells } = await client.readCells({
      sheet,
      cells: places,
      what: ['display', 'input', 'numFmt'],
      dayFirst,
    })
    for (const { row, col, display = '', input = '', numFmt = '' } of cells) {
      place(read.inputs, row - 1, col - 1, input)
      place(read.displays, row - 1, col - 1, parseSparkline(input) ? '' : display)
      place(read.numFmts, row - 1, col - 1, numFmt)
    }
  }
  return read
}
