export const DECIDE_AT = 10

export const REFRESH_AT = 64

const MAX_OFFSET = 128
const FOLLOW = 0.6

export const pullOffset = (dy: number) =>
  dy <= 0 ? 0 : MAX_OFFSET * (1 - Math.exp((-dy * FOLLOW) / MAX_OFFSET))

export type PullPhase = 'pending' | 'pull' | 'other'

export interface PullMove {
  phase: PullPhase
  offset: number
}

export const createPullGesture = () => {
  let origin: { x: number; y: number } | null = null
  let phase: PullPhase = 'pending'
  let offset = 0
  const reset = () => {
    origin = null
    phase = 'pending'
    offset = 0
  }

  return {
    start(x: number, y: number, scrollTop: number, touchCount = 1) {
      phase = 'pending'
      offset = 0
      origin = touchCount === 1 && scrollTop <= 0 ? { x, y } : null
    },

    move(x: number, y: number): PullMove {
      if (!origin) return { phase: 'other', offset: 0 }
      const dx = x - origin.x
      const dy = y - origin.y
      const downward = dy > Math.abs(dx)
      if (phase === 'pending' && Math.hypot(dx, dy) >= DECIDE_AT)
        phase = downward ? 'pull' : 'other'
      offset = phase === 'pull' || (phase === 'pending' && downward) ? pullOffset(dy) : 0
      return { phase, offset }
    },

    end(): boolean {
      const refresh = phase === 'pull' && offset >= REFRESH_AT
      reset()
      return refresh
    },

    cancel: reset,
  }
}
