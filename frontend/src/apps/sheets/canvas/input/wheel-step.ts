export const ROWS_PER_NOTCH = 4
const NOTCH_MIN_PX = 50
const STREAM_GAP_MS = 300
const EDGE_EPS = 0.5

export interface WheelSample {
  deltaMode: number
  deltaX: number
  deltaY: number
  timeStamp: number
}

export type WheelKind = 'notch' | 'free'

export function createWheelSort(): (e: WheelSample) => WheelKind {
  let lastFree = -Infinity
  return (e) => {
    if (e.deltaMode !== 0) return 'notch'
    const big = Math.max(Math.abs(e.deltaX), Math.abs(e.deltaY)) >= NOTCH_MIN_PX
    if (big && e.timeStamp - lastFree >= STREAM_GAP_MS) return 'notch'
    lastFree = e.timeStamp
    return 'free'
  }
}

export interface StepAxis {
  first: number
  last: number
  edge(i: number): number
  size(i: number): number
}

function topAt(a: StepAxis, pos: number): number {
  let lo = a.first
  let hi = a.last
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a.edge(mid) + a.size(mid) > pos) hi = mid
    else lo = mid + 1
  }
  return lo
}

export function stepScroll(a: StepAxis, pos: number, n: number): number {
  if (a.first > a.last || !n) return pos
  let t = topAt(a, pos)
  const end = a.edge(t) + a.size(t)
  if (end - pos <= EDGE_EPS && t < a.last) t = topAt(a, end)
  if (Math.abs(pos - a.edge(t)) > EDGE_EPS) return n > 0 ? a.edge(t) + a.size(t) : a.edge(t)
  let k = t
  for (let left = Math.abs(n); left > 0;) {
    if (n > 0 ? k >= a.last : k <= a.first) break
    k += Math.sign(n)
    if (a.size(k) > 0) left--
  }
  return a.edge(k)
}
