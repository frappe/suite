export const LOCK_AT = 10

export const COMMIT_SHARE = 0.3
const FLING_SPEED = 0.4
const SPEED_WINDOW = 80

export type SwipeOffset = 1 | -1

export type SwipePhase = 'pending' | 'drag' | 'scroll'

export interface SwipeMove {
  phase: SwipePhase
  dx: number
}

interface Point {
  x: number
  y: number
  t: number
}

export const dragHeading = (dx: number, width: number): SwipeOffset | 0 =>
  Math.abs(dx) < width * COMMIT_SHARE ? 0 : dx < 0 ? 1 : -1

export const createSwipeGesture = () => {
  let origin: Point | null = null
  let phase: SwipePhase = 'pending'
  let trail: Point[] = []

  return {
    start(x: number, y: number, t: number, touchCount = 1) {
      phase = 'pending'
      origin = touchCount === 1 ? { x, y, t } : null
      trail = origin ? [origin] : []
    },

    move(x: number, y: number, t: number): SwipeMove {
      if (!origin) return { phase: 'scroll', dx: 0 }
      const dx = x - origin.x
      const dy = y - origin.y
      if (phase === 'pending' && Math.hypot(dx, dy) >= LOCK_AT)
        phase = Math.abs(dx) > Math.abs(dy) ? 'drag' : 'scroll'
      trail.push({ x, y, t })
      while (trail.length > 2 && t - trail[0]!.t > SPEED_WINDOW) trail.shift()
      return { phase, dx: phase === 'drag' ? dx : 0 }
    },

    end(x: number, t: number, width: number): SwipeOffset | null {
      const from = trail[0]
      const dragged = phase === 'drag' && origin ? x - origin.x : 0
      origin = null
      phase = 'pending'
      trail = []
      if (!dragged) return null

      const speed = from && t > from.t ? (x - from.x) / (t - from.t) : 0
      const fast = Math.abs(speed) >= FLING_SPEED
      if (fast && Math.sign(speed) !== Math.sign(dragged)) return null
      if (fast) return dragged < 0 ? 1 : -1
      return dragHeading(dragged, width) || null
    },

    cancel() {
      origin = null
      phase = 'pending'
      trail = []
    },
  }
}
