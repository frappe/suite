// Every message frame in a conversation posts to the window: one listener hears them all and hands
// each message to the frame it came from, where a listener per frame made every message wake every
// frame's handler, a long thread's worth of them (implementation.md, P11).

type FrameWindow = () => Window | null | undefined
type Handler = (event: MessageEvent) => void

const frames = new Map<FrameWindow, Handler>()

const dispatch = (event: MessageEvent) => {
  if (!event.source) return
  for (const [windowOf, handle] of frames)
    if (windowOf() === event.source) return void handle(event)
}

/** Hand the messages `windowOf()`'s frame posts to `handle`, until the returned call stops it. */
export const listenToFrame = (windowOf: FrameWindow, handle: Handler): (() => void) => {
  if (!frames.size) window.addEventListener('message', dispatch)
  frames.set(windowOf, handle)
  return () => {
    frames.delete(windowOf)
    if (!frames.size) window.removeEventListener('message', dispatch)
  }
}
