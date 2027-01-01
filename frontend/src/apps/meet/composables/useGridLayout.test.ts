import { expect, it } from 'vitest'

import { arrangePins, createGridLayout } from './useGridLayout'

it('gives the stage to the newest share and moves every other pin to the strip', () => {
  const grid = createGridLayout()
  const arranged = () => {
    const { stage, strip } = arrangePins(grid.pinnedTiles.value)
    return { stage: stage.map((tile) => tile.id), strip: strip.map((tile) => tile.id) }
  }
  grid.pinTile('participant', 'asha')
  grid.pinTile('participant', 'ben')
  expect(arranged()).toEqual({ stage: ['asha', 'ben'], strip: [] })

  grid.pinTile('screenshare', 'chen')
  grid.pinTile('content', 'agenda')
  grid.pinTile('participant', 'dia')
  expect(arranged()).toEqual({ stage: ['agenda'], strip: ['chen', 'asha', 'ben', 'dia'] })

  grid.spotlight('screenshare', 'chen')
  expect(arranged()).toEqual({ stage: ['chen'], strip: ['agenda', 'asha', 'ben', 'dia'] })
  expect(grid.isOnStage('screenshare', 'chen')).toBe(true)
  expect(grid.isOnStage('content', 'agenda')).toBe(false)

  grid.unpinTile('screenshare', 'chen')
  grid.unpinTile('content', 'agenda')
  expect(arranged()).toEqual({ stage: ['asha', 'ben', 'dia'], strip: [] })
})
