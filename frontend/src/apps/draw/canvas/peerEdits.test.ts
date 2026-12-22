import { describe, expect, it } from 'vitest'

import type { PeerDraft } from '../collab/presence'
import { routeLine } from './binding'
import { createPeerEdits, PEER_EDIT_LINGER_MS, type PeerEditSource } from './peerEdits'
import type { LineShape, RectangleShape, TextShape } from './scene'
import type { Shape } from './selection'

const box = (id: string, x: number): RectangleShape => ({
  id,
  x,
  y: 0,
  width: 100,
  height: 50,
  rotation: 0,
  cornerRadius: 0,
})

const a = box('a', 0)
const b = box('b', 300)
const tied: LineShape = routeLine(
  {
    id: 'arrow',
    kind: 'arrow',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 0 },
    startBinding: { id: 'a', at: [1, 0.5] },
    endBinding: { id: 'b', at: [0, 0.5] },
  },
  (id) => (id === 'a' ? a : id === 'b' ? b : undefined),
)
const scene: Shape[] = [a, b, tied]

function peer(draft: PeerDraft | null, selection: string[] = ['b']): PeerEditSource {
  return { pid: 7, selection, draft }
}

const move = (dx: number, extra: Partial<PeerDraft> = {}): PeerDraft => ({
  kind: 'move',
  dx,
  dy: 10,
  count: 1,
  ...extra,
})

describe('showing a shape someone else is dragging', () => {
  it('moves the shape and routes its attached arrow, without changing the stored shapes', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50))], scene, 0)

    const shown = edits.shown(scene)
    expect(shown.get('b')).toMatchObject({ x: 350, y: 10 })
    expect(shown.get('arrow')).toMatchObject({ start: tied.start, end: { x: 349, y: 35 } })
    expect(shown.has('a')).toBe(false)
    expect(scene).toEqual([a, b, tied])
  })

  it('moves a selected arrow with its shapes, keeping it attached to them', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50, { count: 3 }), ['a', 'b', 'arrow'])], scene, 0)

    expect(edits.shown(scene).get('arrow')).toMatchObject({
      start: { x: tied.start.x + 50, y: tied.start.y + 10 },
      endBinding: tied.endBinding,
    })
  })

  it('shows nothing when the shared selection is not the whole selection', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50, { count: 2 }))], scene, 0)

    expect(edits.shown(scene).size).toBe(0)
  })

  it('resizes one shape from its new box, but leaves a text box to the saved result', () => {
    const edits = createPeerEdits()
    const reshape: PeerDraft = {
      kind: 'reshape',
      id: 'b',
      x: 280,
      y: 0,
      width: 120,
      height: 50,
      rotation: 0,
    }
    edits.hear([peer(reshape)], scene, 0)
    expect(edits.shown(scene).get('b')).toMatchObject({ x: 280, width: 120 })
    expect(edits.shown(scene).get('arrow')).toMatchObject({ end: { x: 279, y: 25 } })

    const text: TextShape = {
      ...box('b', 300),
      kind: 'text',
      text: 'hi',
      fontSize: 16,
      wrap: false,
    }
    const withText = [a, text, tied]
    const other = createPeerEdits()
    other.hear([peer(reshape)], withText, 0)
    expect(other.shown(withText).size).toBe(0)
  })

  it('shows the stored shape once the finished move arrives, never moving it twice', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50))], scene, 0)
    edits.hear([peer(move(50, { done: true }))], scene, 10)
    const movedB = { ...b, x: 350, y: 10 }
    const saved = [a, movedB, routeLine(tied, (id) => (id === 'a' ? a : movedB))]

    expect(edits.shown(saved).size).toBe(0)
  })

  it('never moves a quick drag twice when its saved move arrives before its only draft', () => {
    const edits = createPeerEdits()
    const movedB = { ...b, x: 350, y: 10 }
    const saved = [a, movedB, routeLine(tied, (id) => (id === 'a' ? a : movedB))]
    edits.hear([peer(move(50, { done: true }))], saved, 0)

    expect(edits.shown(saved).size).toBe(0)
  })

  it('keeps a finished move until the saved one arrives or a moment passes', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50))], scene, 0)
    edits.hear([peer(move(50, { done: true }))], scene, 10)
    edits.hear([peer(null)], scene, 20)

    expect(edits.shown(scene).get('b')).toMatchObject({ x: 350 })
    expect(edits.nextExpiry()).toBe(20 + PEER_EDIT_LINGER_MS)
    edits.hear([peer(null)], scene, 20 + PEER_EDIT_LINGER_MS)
    expect(edits.shown(scene).size).toBe(0)
  })

  it('drops a cancelled drag at once, and a peer who left', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50))], scene, 0)
    expect(edits.hear([peer(null)], scene, 10)).toBe(true)
    expect(edits.shown(scene).size).toBe(0)

    edits.hear([peer(move(50, { done: true }))], scene, 20)
    edits.hear([], scene, 30)
    expect(edits.shown(scene).size).toBe(0)
  })

  it('starts from the shapes as they are when the next drag begins', () => {
    const edits = createPeerEdits()
    edits.hear([peer(move(50, { done: true }))], scene, 0)
    const saved = [a, { ...b, x: 350, y: 10 }, tied]
    edits.hear([peer(move(20))], saved, 10)

    expect(edits.shown(saved).get('b')).toMatchObject({ x: 370, y: 20 })
  })
})
