import { expect, it } from 'vitest'

import { arrangeStage, stageShape, type StageArea, type TileBox } from './stageBoxes'

const desktop = { width: 1400, height: 760 }
const phone = { width: 374, height: 640 }
const one = (key: string) => ({ key, span: 1 })
const wide = (key: string) => ({ key, span: 2 })
const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
})
const gallery = (count: number, area: StageArea) => [
  ...arrangeStage(area, {
    main: Array.from({ length: count }, (_, index) => String(index)),
    strip: [],
    stripColumns: 1,
  }).boxes.values(),
]

it('fills the stage with one tile and picks the rows that show the largest pictures', () => {
  expect(gallery(1, desktop)).toEqual([box(0, 0, 1400, 760)])
  expect(gallery(2, desktop)).toEqual([box(0, 119, 696, 522), box(704, 119, 696, 522)])
  expect(gallery(3, desktop)).toEqual([
    box(0, 0, 696, 376),
    box(704, 0, 696, 376),
    box(352, 384, 696, 376),
  ])
  expect(gallery(2, phone).map(({ left }) => left)).toEqual([0, 0])
})

it('puts the strip beside a wide stage and below a tall one', () => {
  const contents = { main: ['pin'], strip: [one('you'), one('ben')], stripColumns: 1 }
  expect(Object.fromEntries(arrangeStage(desktop, contents).boxes)).toEqual({
    pin: box(0, 0, 1132, 760),
    you: box(1144, 0, 256, 184),
    ben: box(1144, 192, 256, 184),
  })
  expect(Object.fromEntries(arrangeStage(phone, contents).boxes)).toEqual({
    pin: box(0, 0, 374, 508),
    you: box(0, 520, 119, 120),
    ben: box(127, 520, 120, 120),
  })
})

it('gives wide pins a full strip row', () => {
  const { boxes } = arrangeStage(desktop, {
    main: ['share'],
    strip: [wide('asha'), one('you'), one('dia'), one('ben')],
    stripColumns: 2,
  })
  expect(boxes.get('asha')).toEqual(box(1112, 0, 288, 184))
  expect(boxes.get('you')).toEqual(box(1112, 192, 140, 184))
  expect(boxes.get('ben')).toEqual(box(1112, 384, 140, 184))
})

it.each([
  ['desktop', 1400, 760],
  ['laptop with a side panel', 620, 640],
  ['phone', 374, 640],
  ['phone on its side', 780, 280],
  ['tiny window', 240, 200],
])('keeps every tile inside the stage without overlaps on a %s', (_name, width, height) => {
  const overlaps = (a: TileBox, b: TileBox) =>
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  for (let mainCount = 1; mainCount <= 16; mainCount++) {
    for (const [stripCount, stripColumns] of [
      [0, 1],
      [4, 1],
      [8, 2],
    ]) {
      const { boxes } = arrangeStage(
        { width, height },
        {
          main: Array.from({ length: mainCount }, (_, index) => `main-${index}`),
          strip: Array.from({ length: stripCount }, (_, index) => one(`strip-${index}`)),
          stripColumns,
        },
      )
      const placed = [...boxes.values()]
      expect(placed).toHaveLength(mainCount + stripCount)
      placed.forEach((tile, index) => {
        expect(tile.width).toBeGreaterThan(0)
        expect(tile.height).toBeGreaterThan(0)
        expect(tile.left).toBeGreaterThanOrEqual(0)
        expect(tile.top).toBeGreaterThanOrEqual(0)
        expect(tile.left + tile.width).toBeLessThanOrEqual(width)
        expect(tile.top + tile.height).toBeLessThanOrEqual(height)
        expect(placed.slice(index + 1).some((other) => overlaps(tile, other))).toBe(false)
      })
    }
  }
})

it('sizes capacity from the stage rather than the window', () => {
  expect(stageShape(desktop)).toEqual({
    galleryCapacity: 16,
    isStripBelow: false,
    stripRows: 4,
    stripMaxColumns: 2,
  })
  expect(stageShape({ width: 1260, height: 440 })).toMatchObject({ galleryCapacity: 16 })
  expect(stageShape(phone)).toMatchObject({ galleryCapacity: 8, isStripBelow: true })
  expect(stageShape({ width: 780, height: 280 })).toEqual({
    galleryCapacity: 6,
    isStripBelow: false,
    stripRows: 2,
    stripMaxColumns: 2,
  })
})

it('changes its signature when tiles are rearranged, not when the stage only grows', () => {
  const contents = { main: ['a', 'b'], strip: [one('you')], stripColumns: 1 }
  const signature = (area: StageArea, changes = {}) =>
    arrangeStage(area, { ...contents, ...changes }).signature
  expect(signature({ width: 1390, height: 750 })).toBe(signature(desktop))
  expect(signature(desktop, { main: ['a'] })).not.toBe(signature(desktop))
  expect(signature(phone)).not.toBe(signature(desktop))
})
