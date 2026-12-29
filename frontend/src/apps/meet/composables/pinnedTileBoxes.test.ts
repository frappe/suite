import { expect, it } from 'vitest'

import { pinnedTileBoxes } from './pinnedTileBoxes'

const desktop = { width: 1132, height: 760 }
const phone = { width: 374, height: 508 }

it('gives a single pin the whole area', () => {
  expect(pinnedTileBoxes(1, desktop)).toEqual([{ left: 0, top: 0, width: 1132, height: 760 }])
})

it('stacks two pins when that shows a larger picture than two columns', () => {
  expect(pinnedTileBoxes(2, desktop)).toEqual([
    { left: 192, top: 0, width: 748, height: 374 },
    { left: 192, top: 386, width: 748, height: 374 },
  ])
  expect(pinnedTileBoxes(2, phone)).toEqual([
    { left: 0, top: 0, width: 374, height: 248 },
    { left: 0, top: 260, width: 374, height: 248 },
  ])
})

it('puts two pins side by side in a wide, short area', () => {
  expect(pinnedTileBoxes(2, { width: 1212, height: 400 })).toEqual([
    { left: 0, top: 0, width: 600, height: 400 },
    { left: 612, top: 0, width: 600, height: 400 },
  ])
})

it('arranges three and four pins in two rows, centring an incomplete one', () => {
  expect(pinnedTileBoxes(3, desktop)).toEqual([
    { left: 0, top: 0, width: 560, height: 374 },
    { left: 572, top: 0, width: 560, height: 374 },
    { left: 286, top: 386, width: 560, height: 374 },
  ])
  expect(pinnedTileBoxes(4, desktop).map(({ left, top }) => [left, top])).toEqual([
    [0, 0],
    [572, 0],
    [0, 386],
    [572, 386],
  ])
})

it('places nothing before the area is measured', () => {
  expect(pinnedTileBoxes(2, { width: 0, height: 0 })).toEqual([])
})
