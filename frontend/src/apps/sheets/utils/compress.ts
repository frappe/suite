const MARKER = '_z'
const KIND = 'gzip'

export function isDecompressionSupported(): boolean {
  return typeof DecompressionStream !== 'undefined'
}

export async function decodeFromDownload(
  stored: string | null | undefined,
): Promise<string | null | undefined> {
  if (!stored || typeof stored !== 'string') return stored
  if (!stored.startsWith('{"_z"')) return stored
  let env
  try {
    env = JSON.parse(stored)
  } catch {
    return stored
  }
  if (!env || env[MARKER] !== KIND || typeof env.data !== 'string') return stored
  return _gunzip(env.data)
}

async function _gunzip(base64: string): Promise<string> {
  const bytes = _base64ToBytes(base64)
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).text()
}

function _base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
