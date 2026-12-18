import { expect, it } from 'vitest'
import * as Y from 'yjs'

import { restoreEdit } from './restore'
import { readScene, writeScene } from './scene'

const BOX = { id: 'box', x: 0, y: 0, width: 40, height: 20, order: 1 }
const LINE = { id: 'line', start: { x: 0, y: 0 }, end: { x: 10, y: 10 }, order: 2 }

function versionOf(scene: Parameters<typeof writeScene>[1]) {
  const doc = new Y.Doc()
  writeScene(doc, scene)
  return Y.encodeStateAsUpdate(doc)
}

it('makes the drawing the version: brings back deleted shapes, drops added ones, undoes moves', () => {
  const state = versionOf({ rectangles: [BOX], lines: [LINE] })
  const now = new Y.Doc()
  Y.applyUpdate(now, state)
  writeScene(now, {
    rectangles: [
      { ...BOX, x: 300 },
      { id: 'added', x: 5, y: 5, width: 1, height: 1, order: 3 },
    ],
    lines: [],
  })

  restoreEdit(now, state)

  expect(readScene(now)).toEqual({ rectangles: [BOX], lines: [LINE] })
})

it('keeps the ids of shapes that are still there, and writes everything in one change', () => {
  const state = versionOf({ rectangles: [BOX], lines: [] })
  const now = new Y.Doc()
  Y.applyUpdate(now, state)
  writeScene(now, { rectangles: [{ ...BOX, x: 300 }], lines: [LINE] })
  const kept = now.getMap('rectangles').get('box')
  let changes = 0
  now.on('afterTransaction', () => changes++)

  restoreEdit(now, state)

  expect(now.getMap('rectangles').get('box')).toBe(kept)
  expect(changes).toBe(1)
})

it('restores into a drawing that never shared history with the version', () => {
  const state = versionOf({ rectangles: [BOX], lines: [LINE] })
  const now = new Y.Doc()
  writeScene(now, { rectangles: [{ ...BOX, id: 'other' }], lines: [] })

  restoreEdit(now, state)

  expect(readScene(now)).toEqual({ rectangles: [BOX], lines: [LINE] })
})
