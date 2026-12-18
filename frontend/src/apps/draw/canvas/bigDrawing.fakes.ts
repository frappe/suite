import type { Point } from './geometry'
import type { FreeDrawShape, LineShape, RectangleShape, TextShape } from './scene'
import type { Scene } from './selection'

export const BIG_DRAWING_SHAPES = 2000

const COLUMNS = 50
const CELL = { width: 220, height: 180 }
const WORDS = ['Plan', 'Review the launch checklist', 'API', 'Ship it', 'Customer call notes']

function strokeAround(origin: Point, seed: number): Point[] {
  return Array.from({ length: 24 }, (_, index) => ({
    x: origin.x + index * 6,
    y: origin.y + 30 + Math.sin(index / 3 + seed) * 25,
  }))
}

export function bigDrawing(count = BIG_DRAWING_SHAPES): Scene {
  const scene: Scene = { rectangles: [], lines: [] }
  for (let index = 0; index < count; index++) {
    const column = index % COLUMNS
    const row = Math.floor(index / COLUMNS)
    const x = column * CELL.width
    const y = row * CELL.height
    const id = `big-${index}`
    const order = index
    const kind = index % 5
    if (kind === 0 || kind === 1) {
      const box: RectangleShape = {
        id,
        order,
        x,
        y,
        width: 160,
        height: 100,
        rotation: 0,
        cornerRadius: 8,
        label: WORDS[Math.floor(index / 5) % WORDS.length],
      }
      if (kind === 0) scene.rectangles.push(box)
      else scene.rectangles.push({ ...box, kind: index % 2 ? 'ellipse' : 'diamond' })
    } else if (kind === 2) {
      const text: TextShape = {
        id,
        order,
        kind: 'text',
        x,
        y,
        width: 160,
        height: 60,
        rotation: 0,
        cornerRadius: 0,
        text: `${WORDS[Math.floor(index / 5) % WORDS.length]} ${index}`,
        fontSize: 16,
        wrap: true,
      }
      scene.rectangles.push(text)
    } else if (kind === 3) {
      const arrow: LineShape = {
        id,
        order,
        kind: 'arrow',
        start: { x, y: y + 50 },
        end: { x: x + 180, y: y + 90 },
      }
      scene.lines.push(arrow)
    } else {
      const points = strokeAround({ x, y }, index)
      const stroke: FreeDrawShape = {
        id,
        order,
        kind: 'freedraw',
        x,
        y,
        width: 138,
        height: 110,
        rotation: 0,
        cornerRadius: 0,
        points,
        pressures: points.map(() => 0.5),
        simulatePressure: true,
      }
      scene.rectangles.push(stroke)
    }
  }
  return scene
}
