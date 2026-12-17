import { describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import type { PeerOnCanvas } from '../canvas/drawingDocument'
import PeerPointers from '../components/PeerPointers.vue'
import { compactDraft, drawPosition, MAX_DRAFT_POINTS, type PeerDraft } from './presence'

describe('live peer drawing drafts in presence', () => {
  it('compacts long freedraw strokes within the realtime presence byte budget', () => {
    const points = Array.from({ length: 500 }, (_, i) => ({
      x: i * 1.33333,
      y: Math.sin(i) * 200.66666,
    }))
    const compacted = compactDraft({ kind: 'freedraw', points, strokeWidth: 3.25 })
    expect(compacted.kind).toBe('freedraw')
    if (compacted.kind !== 'freedraw') return
    expect(compacted.points.length).toBe(MAX_DRAFT_POINTS)
    expect(compacted.points[0]).toEqual({ x: 0, y: 0 })
    expect(compacted.points.at(-1)).toEqual({
      x: Math.round(points.at(-1)!.x * 10) / 10,
      y: Math.round(points.at(-1)!.y * 10) / 10,
    })

    const state = {
      cursor: { pointer: { x: 100, y: 200 }, selection: [], draft: compacted },
      at: 42,
    }
    expect(new TextEncoder().encode(JSON.stringify(state)).byteLength).toBeLessThanOrEqual(2048)
  })

  it('parses valid drafts and drops malformed ones', () => {
    expect(
      drawPosition({
        draft: { kind: 'rectangle', x: 10, y: 20, width: 80, height: 40, cornerRadius: 8 },
      }),
    ).toEqual({
      draft: { kind: 'rectangle', x: 10, y: 20, width: 80, height: 40, cornerRadius: 8 },
    })
    expect(
      drawPosition({ draft: { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 50, y: 30 } } }),
    ).toEqual({
      draft: { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 50, y: 30 } },
    })
    expect(
      drawPosition({ draft: { kind: 'rectangle', x: 0, y: 0, width: -5, height: 10 } }),
    ).toBeNull()
    expect(drawPosition({ draft: { kind: 'freedraw', points: [] } })).toBeNull()
    expect(drawPosition({ draft: { kind: 'unknown', x: 0, y: 0 } })).toBeNull()
  })

  it('renders a peer draft live on canvas and clears it when drawing ends', async () => {
    const draft = ref<PeerDraft | null>({
      kind: 'rectangle',
      x: 10,
      y: 20,
      width: 100,
      height: 60,
    })
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({
      setup() {
        return () =>
          h('svg', [
            h(PeerPointers, {
              peers: [
                {
                  pid: 7,
                  user: 'alex@example.com',
                  name: 'Alex',
                  colour: undefined,
                  pointer: { x: 110, y: 80 },
                  selection: [],
                  draft: draft.value,
                  view: null,
                } satisfies PeerOnCanvas,
              ],
              shapes: [],
              scale: 1,
            }),
          ])
      },
    })
    app.mount(host)
    try {
      expect(host.querySelector('rect[data-peer-draft="7"]')).not.toBeNull()

      draft.value = {
        kind: 'freedraw',
        points: [
          { x: 0, y: 0 },
          { x: 15, y: 25 },
        ],
        strokeWidth: 4,
      }
      await nextTick()
      const stroke = host.querySelector('path[data-peer-draft="7"]')
      expect(stroke).not.toBeNull()
      expect(stroke?.getAttribute('d')).toBe('M 0 0 L 15 25')

      draft.value = null
      await nextTick()
      expect(host.querySelector('[data-peer-draft="7"]')).toBeNull()
    } finally {
      app.unmount()
      host.remove()
    }
  })

  it('keeps a pointer, a selection and a view, and drops what does not read as one', () => {
    expect(
      drawPosition({
        pointer: { x: 1, y: 2 },
        selection: ['a', 3],
        view: { x: 5, y: 6, scale: 2 },
      }),
    ).toEqual({ pointer: { x: 1, y: 2 }, selection: ['a'], view: { x: 5, y: 6, scale: 2 } })
    expect(drawPosition({ view: { x: 5, y: 6, scale: 0 } })).toBeNull()
    expect(drawPosition({ view: { x: 5, y: 6, scale: 1 } })).toEqual({
      view: { x: 5, y: 6, scale: 1 },
    })
  })
})
