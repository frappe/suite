export function bufferToBase64(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

export function bytesFromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export const INFO_FRAME_AT = (senderId: number, mediaType: string, generation: number): string =>
  `meet-e2ee|frame|${senderId}|${mediaType}|${generation}`

export const INFO_CHAT = 'meet-e2ee|chat'

export const INFO_POLL = 'meet-e2ee|poll'

export function encodeInfo(s: string): Uint8Array<ArrayBuffer> {
  const src = new TextEncoder().encode(s)
  const out = new Uint8Array(src.length)
  out.set(src)
  return out
}

export async function deriveContentKey(
  secret: Uint8Array<ArrayBuffer>,
  info: string,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: encodeInfo(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function sessionFingerprintOf(
  secret: Uint8Array<ArrayBuffer>,
  keyVersion: number,
): Promise<string> {
  const prefix = new TextEncoder().encode(`meet-e2ee-session|${keyVersion}|`)
  const input = new Uint8Array(prefix.length + secret.length)
  input.set(prefix, 0)
  input.set(secret, prefix.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', input)).slice(0, 16)
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0').toUpperCase())
  return hex.join('').replace(/.{4}(?=.)/g, '$& ')
}

export async function exportEd25519PublicKey(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', key)
  return bufferToBase64(raw)
}

export async function importEd25519PublicKey(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', bytesFromBase64(b64), { name: 'Ed25519' }, true, ['verify'])
}

export async function ed25519KeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
}
