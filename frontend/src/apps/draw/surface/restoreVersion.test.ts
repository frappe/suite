import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'

import type { RestoreResult, RoomStatus } from '@/platform/collab'

import { readScene, writeScene } from '../collab/scene'
import { restoreVersion } from './restoreVersion'
import { json, liveVersion } from './versions.fakes'

const BOX = {
  id: 'box',
  x: 10,
  y: 20,
  width: 40,
  height: 20,
  rotation: 0,
  cornerRadius: 0,
  order: 1,
}
const ADDED = {
  id: 'added',
  x: 0,
  y: 0,
  width: 5,
  height: 5,
  rotation: 0,
  cornerRadius: 0,
  order: 2,
}

function roomOn(doc: Y.Doc, outcome: RestoreResult = { outcome: 'landed' }, stateMax = 1 << 20) {
  return {
    doc,
    status: fromPartial<RoomStatus>({ limits: { state_max: stateMax } }),
    flush: vi.fn(async () => {}),
    restoreVersion: vi.fn(async (_seq: number, edit: () => void): Promise<RestoreResult> => {
      if (outcome.outcome !== 'refused') edit()
      return outcome
    }),
  }
}

function drawingWith(...rectangles: (typeof BOX)[]) {
  const doc = new Y.Doc()
  writeScene(doc, { rectangles, lines: [] })
  return doc
}

describe('restoring a version of a live drawing', () => {
  it('makes the drawing the version after sending what is unsent, and says so', async () => {
    const then = drawingWith(BOX)
    const now = drawingWith(BOX, ADDED)
    const room = roomOn(now)
    const forgetSteps = vi.fn()

    const notice = await restoreVersion(room, 4, await liveVersion(then), forgetSteps)

    expect(readScene(now)).toEqual(readScene(then))
    expect(notice).toEqual({ isRestored: true, message: 'Version restored' })
    expect(room.flush).toHaveBeenCalledBefore(room.restoreVersion)
    expect(room.restoreVersion).toHaveBeenCalledWith(4, expect.any(Function))
    expect(forgetSteps).toHaveBeenCalledOnce()
  })

  it('says when the drawing already matches the version', async () => {
    const room = roomOn(drawingWith(BOX), { outcome: 'unchanged' })

    const notice = await restoreVersion(room, 4, await liveVersion(drawingWith(BOX)), () => {})

    expect(notice).toEqual({
      isRestored: true,
      message: 'The drawing already matches this version',
    })
  })

  it('tells a refused restore, and leaves the drawing as it was', async () => {
    const now = drawingWith(BOX, ADDED)
    const room = roomOn(now, { outcome: 'refused', refusal: 'restoring' })

    const notice = await restoreVersion(room, 4, await liveVersion(drawingWith(BOX)), () => {})

    expect(notice).toEqual({
      isRestored: false,
      message: 'Someone else is restoring. Try again soon.',
    })
    expect(readScene(now).rectangles.map(({ id }) => id)).toEqual(['box', 'added'])
  })

  it('refuses bytes it cannot read without starting a restore', async () => {
    const room = roomOn(drawingWith(BOX))

    const notice = await restoreVersion(room, 4, json({}), () => {})

    expect(notice).toMatchObject({ isRestored: false, message: "This version can't be restored" })
    expect(room.restoreVersion).not.toHaveBeenCalled()
  })

  it('refuses a version past the size cap without starting a restore', async () => {
    const room = roomOn(drawingWith(BOX), { outcome: 'landed' }, 8)

    const notice = await restoreVersion(room, 4, await liveVersion(drawingWith(BOX)), () => {})

    expect(notice).toEqual({
      isRestored: false,
      message: 'This version is too large to restore',
    })
    expect(room.restoreVersion).not.toHaveBeenCalled()
  })
})

describe('restoring a version saved before live editing', () => {
  it('upgrades it in the tab and restores it', async () => {
    const now = drawingWith(ADDED)
    const room = roomOn(now)

    const notice = await restoreVersion(
      room,
      2,
      json({ schema: 'drawing/1', content: { rectangles: [BOX], lines: [] } }),
      () => {},
    )

    expect(notice.isRestored).toBe(true)
    expect(readScene(now)).toEqual({ rectangles: [BOX], lines: [] })
  })

  it('says plainly when the old version cannot be drawn, and leaves the drawing alone', async () => {
    const now = drawingWith(ADDED)
    const room = roomOn(now)

    const notice = await restoreVersion(
      room,
      2,
      json({ schema: 'drawing/1', content: { rectangles: [{ id: 'bad', x: 'left' }], lines: [] } }),
      () => {},
    )

    expect(notice).toMatchObject({ isRestored: false, message: "This version can't be restored" })
    expect(room.restoreVersion).not.toHaveBeenCalled()
    expect(readScene(now)).toEqual({ rectangles: [ADDED], lines: [] })
  })
})
