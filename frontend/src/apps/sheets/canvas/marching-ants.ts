import type { FrameScheduler } from './render-loop.js'

export interface AntsRect {
  r0: number
  c0: number
  r1: number
  c1: number
}

export interface MarchingAnts {
  readonly rect: AntsRect | null
  readonly phase: number
  set(rect: Partial<AntsRect> | null | undefined): void
  cancel(): void
}

const STEP_MS = 50
const STEP = 1.5
const WRAP = 1000

const antSteps: FrameScheduler = {
  request: (cb) => window.setTimeout(cb, STEP_MS),
  cancel: (handle) => window.clearTimeout(handle),
}

export function createMarchingAnts(
  render: () => void,
  frames: FrameScheduler = antSteps,
): MarchingAnts {
  let rect: AntsRect | null = null
  let phase = 0
  let frame: number | null = null

  function step(): void {
    frame = null
    if (!rect) return
    phase = (phase + STEP) % WRAP
    render()
    frame = frames.request(step)
  }

  function cancel(): void {
    if (frame !== null) {
      frames.cancel(frame)
      frame = null
    }
  }

  function set(r: Partial<AntsRect> | null | undefined): void {
    rect =
      r && r.r0 !== undefined && r.c0 !== undefined && r.r1 !== undefined && r.c1 !== undefined
        ? { r0: r.r0, c0: r.c0, r1: r.r1, c1: r.c1 }
        : null
    cancel()
    if (rect) frame = frames.request(step)
    else render()
  }

  return {
    get rect() {
      return rect
    },
    get phase() {
      return phase
    },
    set,
    cancel,
  }
}
