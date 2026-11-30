const LENGTH_BYTES = 4

export function readFrames(input: Buffer): Buffer[] {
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
