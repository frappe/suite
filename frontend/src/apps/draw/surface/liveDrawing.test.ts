import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import * as Y from 'yjs'

import type { DocumentSession } from '@/apps/drive'

import { createLiveDrawing } from './liveDrawing'

const shared = vi.hoisted(() => ({ cursors: new Array<unknown>() }))

vi.mock('@/api', () => ({ api: {}, client: {}, useUpload: () => ({}) }))
vi.mock('@/platform/collab/peers', () => ({
  peerName: () => 'Ana',
  peopleOf: () => [],
  presenceColours: () => new Map(),
}))
vi.mock('@/platform/collab', () => ({
  isRecoverable: () => true,
  watchConversion: () => ({ stop() {} }),
  openCollabRoom: async () => ({
    state: 'live',
    room: {
      doc: new Y.Doc(),
      status: { canWrite: true, saveState: 'clean', blockReason: null, isReopenNeeded: false },
      presence: {
        peers: [],
        ownPid: 1,
        ownArrival: 0,
        onChange: () => () => {},
        awareness: {
          setLocalStateField: (_field: string, value: unknown) => shared.cursors.push(value),
          getStates: () => new Map(),
          on() {},
          off() {},
        },
      },
      onChange: () => () => {},
      close: async () => {},
      flush: async () => {},
    },
  }),
}))

describe('a whiteboard joining a call', () => {
  it('shares the view the canvas showed before the room opened, so followers land on it', async () => {
    const drawing = createLiveDrawing(
      fromPartial<DocumentSession>({
        nodeId: 'node-1',
        state: ref('Active'),
        access: ref({ role: 40 }),
      }),
    )
    drawing.showView({ x: 120, y: -40, scale: 2 })

    await drawing.open()

    expect(shared.cursors.at(-1)).toMatchObject({ view: { x: 120, y: -40, scale: 2 } })
    drawing.close()
  })
})
