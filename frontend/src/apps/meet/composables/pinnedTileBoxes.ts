interface Size {
  width: number
  height: number
}

export interface TileBox extends Size {
  left: number
  top: number
}

const GAP = 12
const PICTURE_ASPECT = 16 / 9
const MIN_ASPECT = 4 / 3
const MAX_ASPECT = 2

const pictureWidth = ({ width, height }: Size) => Math.min(width, height * PICTURE_ASPECT)

export function pinnedTileBoxes(count: number, area: Size): TileBox[] {
  if (count < 1 || area.width <= 0 || area.height <= 0) return []
  if (count === 1) return [{ left: 0, top: 0, ...area }]

  const layouts = Array.from({ length: count }, (_, index) => {
    const columns = index + 1
    const rows = Math.ceil(count / columns)
    return {
      columns,
      rows,
      width: Math.max(0, (area.width - GAP * (columns - 1)) / columns),
      height: Math.max(0, (area.height - GAP * (rows - 1)) / rows),
    }
  })
  const { columns, rows, ...cell } = layouts.reduce((best, layout) =>
    pictureWidth(layout) > pictureWidth(best) ? layout : best,
  )
  const width = Math.min(cell.width, cell.height * MAX_ASPECT)
  const height = Math.min(cell.height, cell.width / MIN_ASPECT)
  const top = (area.height - rows * height - GAP * (rows - 1)) / 2

  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, count - row * columns)
    const left = (area.width - inRow * width - GAP * (inRow - 1)) / 2
    return {
      left: left + (index % columns) * (width + GAP),
      top: top + row * (height + GAP),
      width,
      height,
    }
  })
}
