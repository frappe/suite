import * as Y from 'yjs'

import { parseScene } from '../canvas/selection'
import { drawFault } from './fault'
import { writeScene } from './scene'

export interface LegacyDrawing {
  scene: unknown
}

export type ConverterAnswer =
  | {
      kind: 'converted'
      state: Uint8Array
      from: 'yjs'
      dropped: never[]
      anchors: Record<string, never>
      threads: never[]
      html: ''
    }
  | { kind: 'failed'; reason: 'too_large' }
  | { kind: 'failed'; reason: 'check'; detail: 'scene' | 'fault' }

const OPEN_KEY = /^[A-Za-z0-9_.:-]{1,128}$/

function withKeyIds<Shape extends { id: string }>(shapes: Shape[], taken: Set<string>): Shape[] {
  let next = 0
  return shapes.map((shape) => {
    if (OPEN_KEY.test(shape.id)) return shape
    let id = `shape-${next}`
    while (taken.has(id)) id = `shape-${++next}`
    taken.add(id)
    return { ...shape, id }
  })
}

export function convertLegacy(legacy: LegacyDrawing, maxState: number): ConverterAnswer {
  let scene
  try {
    scene = parseScene(legacy.scene ?? { rectangles: [], lines: [] })
  } catch {
    return { kind: 'failed', reason: 'check', detail: 'scene' }
  }

  const taken = new Set([...scene.rectangles, ...scene.lines].map(({ id }) => id))
  const doc = new Y.Doc()
  try {
    writeScene(doc, {
      rectangles: withKeyIds(scene.rectangles, taken),
      lines: withKeyIds(scene.lines, taken),
    })
    if (drawFault(doc)) return { kind: 'failed', reason: 'check', detail: 'fault' }
    const state = Y.encodeStateAsUpdate(doc)
    if (state.length > maxState) return { kind: 'failed', reason: 'too_large' }
    return {
      kind: 'converted',
      state,
      from: 'yjs',
      dropped: [],
      anchors: {},
      threads: [],
      html: '',
    }
  } finally {
    doc.destroy()
  }
}
