export interface TouchScrollOptions {
  canvas: HTMLElement
  getZoom(): number
  scrollBy(dx: number, dy: number): void
}

export interface TouchScroll {
  destroy(): void
}

const TAP_SLOP = 8
const HOLD_MS = 60
const GLIDE_MS = 325
const MIN_SPEED = 0.02

const isFinger = (e: PointerEvent): boolean => e.pointerType === 'touch' && e.isPrimary

export function createTouchScroll(o: TouchScrollOptions): TouchScroll {
  const { canvas } = o
  let finger: { x: number; y: number; at: number; swiping: boolean } | null = null
  let vx = 0,
    vy = 0
  let frame: number | null = null

  function scrollBy(dx: number, dy: number): void {
    const z = o.getZoom()
    o.scrollBy(dx / z, dy / z)
  }

  function stop(): void {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    vx = vy = 0
  }

  function glide(last: number): void {
    frame = requestAnimationFrame(() => {
      const now = performance.now()
      const dt = now - last
      const slow = Math.exp(-dt / GLIDE_MS)
      vx *= slow
      vy *= slow
      if (Math.hypot(vx, vy) < MIN_SPEED) {
        stop()
        return
      }
      scrollBy(vx * dt, vy * dt)
      glide(now)
    })
  }

  function onDown(e: PointerEvent): void {
    if (!isFinger(e)) return
    finger = { x: e.clientX, y: e.clientY, at: performance.now(), swiping: false }
  }

  function onMove(e: PointerEvent): void {
    if (!finger || !isFinger(e)) return
    const dx = finger.x - e.clientX
    const dy = finger.y - e.clientY
    if (!finger.swiping && Math.hypot(dx, dy) < TAP_SLOP) return
    const now = performance.now()
    const dt = Math.max(1, now - finger.at)
    vx = (vx + dx / dt) / 2
    vy = (vy + dy / dt) / 2
    finger = { x: e.clientX, y: e.clientY, at: now, swiping: true }
    scrollBy(dx, dy)
  }

  function onUp(e: PointerEvent): void {
    if (!finger || !isFinger(e)) return
    const { at, swiping } = finger
    finger = null
    const now = performance.now()
    if (swiping && now - at < HOLD_MS) glide(now)
  }

  function onCancel(e: PointerEvent): void {
    if (isFinger(e)) finger = null
  }

  canvas.style.touchAction = 'pinch-zoom'
  document.addEventListener('pointerdown', stop, true)
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onCancel)

  return {
    destroy() {
      stop()
      document.removeEventListener('pointerdown', stop, true)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onCancel)
    },
  }
}
