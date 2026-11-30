type FrameWindow = () => Window | null | undefined
type Handler = (event: MessageEvent) => void

const frames = new Map<FrameWindow, Handler>()

const dispatch = (event: MessageEvent) => {
  if (!event.source) return
  for (const [windowOf, handle] of frames)
    if (windowOf() === event.source) return void handle(event)
}

export const listenToFrame = (windowOf: FrameWindow, handle: Handler): (() => void) => {
  if (!frames.size) window.addEventListener('message', dispatch)
  frames.set(windowOf, handle)
  return () => {
    frames.delete(windowOf)
    if (!frames.size) window.removeEventListener('message', dispatch)
  }
}
