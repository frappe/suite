const LENGTH_BYTES = 4
const NETWORK_GLOBALS = ['fetch', 'WebSocket', 'EventSource', 'XMLHttpRequest']

function readFrames(input: Buffer): Buffer[] {
  const frames: Buffer[] = []
  for (let at = 0; at < input.length;) {
    const end = at + LENGTH_BYTES + input.readUInt32LE(at)
    if (end > input.length) {
      throw new RangeError('the request ends inside a frame')
    }

    frames.push(input.subarray(at + LENGTH_BYTES, end))
    at = end
  }

  return frames
}

export function runChild(handle: (frames: Buffer[]) => unknown): void {
  for (const name of NETWORK_GLOBALS) {
    Reflect.deleteProperty(globalThis, name)
  }
  const chunks: Buffer[] = []
  process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk))
  process.stdin.on('end', () => {
    const frames = readFrames(Buffer.concat(chunks))
    chunks.length = 0
    process.stdout.write(JSON.stringify(handle(frames)))
  })
}
