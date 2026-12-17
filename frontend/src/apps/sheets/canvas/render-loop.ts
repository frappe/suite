export interface FrameScheduler {
  request(cb: () => void): number
  cancel(handle: number): void
}

export const browserFrames: FrameScheduler = {
  request: (cb) => requestAnimationFrame(cb),
  cancel: (handle) => cancelAnimationFrame(handle),
}

export interface RenderLoop {
  render(): void
  scheduleRender(): void
  onRender(cb: () => void): () => void
  cancel(): void
}

export function createRenderLoop(
  paint: () => void,
  frames: FrameScheduler = browserFrames,
): RenderLoop {
  let pending: number | null = null
  const listeners: (() => void)[] = []

  function render(): void {
    cancel()
    paint()
    for (const cb of listeners) cb()
  }

  function scheduleRender(): void {
    if (pending !== null) return
    pending = frames.request(() => {
      pending = null
      render()
    })
  }

  function onRender(cb: () => void): () => void {
    listeners.push(cb)
    return () => {
      const i = listeners.indexOf(cb)
      if (i >= 0) listeners.splice(i, 1)
    }
  }

  function cancel(): void {
    if (pending === null) return
    frames.cancel(pending)
    pending = null
  }

  return { render, scheduleRender, onRender, cancel }
}
