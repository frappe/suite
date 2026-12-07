self.onmessage = ({ data: delay }: MessageEvent<number>) => {
  setTimeout(() => self.postMessage(null), delay)
}

self.postMessage(null)
