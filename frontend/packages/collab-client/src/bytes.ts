const HEX_RADIX = 16
const HEX_DIGITS_PER_BYTE = 2
const COMPRESS_MIN_BYTES = 512

export function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) =>
    byte.toString(HEX_RADIX).padStart(HEX_DIGITS_PER_BYTE, '0'),
  ).join('')
}

export function randomHex(byteCount: number) {
  const randomBytes = crypto.getRandomValues(new Uint8Array(byteCount))
  return hex(randomBytes)
}

export function decodeBase64(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) {
    bytes[at] = binary.charCodeAt(at)
  }

  return bytes
}

async function runStream(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = stream.writable.getWriter()
  const writeDone = writer.write(bytes.slice()).then(() => writer.close())
  writeDone.catch(() => {})
  const [buffer] = await Promise.all([new Response(stream.readable).arrayBuffer(), writeDone])
  return new Uint8Array(buffer)
}

export async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream !== 'function') {
    return null
  }

  try {
    return await runStream(bytes, new DecompressionStream('deflate-raw'))
  } catch {
    return null
  }
}

export async function compressGzip(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  if (bytes.byteLength < COMPRESS_MIN_BYTES || typeof CompressionStream !== 'function') {
    return null
  }

  try {
    const compressed = await runStream(bytes, new CompressionStream('gzip'))
    return compressed.byteLength < bytes.byteLength ? compressed : null
  } catch {
    return null
  }
}
