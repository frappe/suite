export interface StageArea {
  width: number
  height: number
}

export interface TileBox extends StageArea {
  left: number
  top: number
}

export interface StageShape {
  galleryCapacity: number
  isStripBelow: boolean
  stripRows: number
  stripMaxColumns: number
}

export interface StripTile {
  key: string
  span: number
}

interface StageContents {
  main: readonly string[]
  strip: readonly StripTile[]
  stripColumns: number
}

interface StageArrangement {
  boxes: Map<string, TileBox>
  signature: string
}

const GAP = 8
const STRIP_GAP = 12
const PICTURE_ASPECT = 16 / 9
const MIN_ASPECT = 4 / 3
const MAX_ASPECT = 2
const MIN_ROW_HEIGHT = 130
const STRIP_BELOW_SLOTS = 3

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
const pictureWidth = ({ width, height }: StageArea) => Math.min(width, height * PICTURE_ASPECT)
const share = (total: number, parts: number) => Math.max(0, (total - GAP * (parts - 1)) / parts)

function snapped(left: number, top: number, width: number, height: number): TileBox {
  const x = Math.round(left)
  const y = Math.round(top)
  return {
    left: x,
    top: y,
    width: Math.round(left + width) - x,
    height: Math.round(top + height) - y,
  }
}

export function stageShape({ width, height }: StageArea): StageShape {
  if (width <= 0 || height <= 0) {
    return { galleryCapacity: 16, isStripBelow: false, stripRows: 4, stripMaxColumns: 2 }
  }
  const rows = clamp(Math.floor(height / MIN_ROW_HEIGHT), 1, 4)
  const columns = width >= 1000 ? 4 : width >= 740 ? 3 : 2
  return {
    galleryCapacity: columns * Math.max(2, rows),
    isStripBelow: width < 740 && width < height * 1.2,
    stripRows: rows,
    stripMaxColumns: width >= 740 ? 2 : 1,
  }
}

function fitTiles(count: number, area: StageArea) {
  if (count === 1) return { columns: 1, boxes: [snapped(0, 0, area.width, area.height)] }
  const layouts = Array.from({ length: count }, (_, index) => {
    const columns = index + 1
    const rows = Math.ceil(count / columns)
    return { columns, rows, width: share(area.width, columns), height: share(area.height, rows) }
  })
  const { columns, rows, ...cell } = layouts.reduce((best, layout) =>
    pictureWidth(layout) > pictureWidth(best) ? layout : best,
  )
  const width = Math.min(cell.width, cell.height * MAX_ASPECT)
  const height = Math.min(cell.height, cell.width / MIN_ASPECT)
  const top = (area.height - rows * height - GAP * (rows - 1)) / 2
  const boxes = Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, count - row * columns)
    const left = (area.width - inRow * width - GAP * (inRow - 1)) / 2
    return snapped(
      left + (index % columns) * (width + GAP),
      top + row * (height + GAP),
      width,
      height,
    )
  })
  return { columns, boxes }
}

export function arrangeStage(area: StageArea, contents: StageContents): StageArrangement {
  const { main, strip } = contents
  const boxes = new Map<string, TileBox>()
  if (area.width <= 0 || area.height <= 0) return { boxes, signature: '' }

  const { isStripBelow, stripRows } = stageShape(area)
  const slots = strip.reduce((total, { span }) => total + span, 0)
  const stripHeight = Math.min(120, area.height * 0.28)
  const stripWidth = Math.min(contents.stripColumns === 2 ? 288 : 256, area.width * 0.3)
  const mainArea = !slots
    ? area
    : isStripBelow
      ? { width: area.width, height: Math.max(0, area.height - stripHeight - STRIP_GAP) }
      : { width: Math.max(0, area.width - stripWidth - STRIP_GAP), height: area.height }

  const columns = isStripBelow ? Math.max(STRIP_BELOW_SLOTS, slots) : contents.stripColumns
  const rows = isStripBelow ? 1 : Math.max(stripRows, Math.ceil(slots / columns))
  const slot = {
    width: share(isStripBelow ? area.width : stripWidth, columns),
    height: share(isStripBelow ? stripHeight : area.height, rows),
  }
  const origin = isStripBelow
    ? { left: 0, top: area.height - stripHeight }
    : { left: area.width - stripWidth, top: 0 }
  let position = 0
  for (const { key, span } of strip) {
    boxes.set(
      key,
      snapped(
        origin.left + (position % columns) * (slot.width + GAP),
        origin.top + Math.floor(position / columns) * (slot.height + GAP),
        span * slot.width + GAP * (span - 1),
        slot.height,
      ),
    )
    position += span
  }

  const fitted = main.length ? fitTiles(main.length, mainArea) : { columns: 0, boxes: [] }
  main.forEach((key, index) => boxes.set(key, fitted.boxes[index]))
  return {
    boxes,
    signature: JSON.stringify([main, fitted.columns, strip, columns, rows, isStripBelow]),
  }
}
