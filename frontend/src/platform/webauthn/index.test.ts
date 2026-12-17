import { describe, expect, it } from 'vitest'

import {
  arrayBufferToBase64Url,
  base64UrlToUint8Array,
  isPasskeyUnavailable,
  isWebAuthnCancelled,
} from './index'

describe('webauthn helpers', () => {
  it('round-trips base64url bytes without padding', () => {
    const original = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    const encoded = arrayBufferToBase64Url(original.buffer)
    expect(encoded).not.toContain('=')
    expect(encoded).not.toContain('+')
    expect(encoded).not.toContain('/')
    expect(Array.from(base64UrlToUint8Array(encoded))).toEqual(Array.from(original))
  })

  it('recognizes user cancellation errors', () => {
    expect(isWebAuthnCancelled(new DOMException('Cancelled', 'NotAllowedError'))).toBe(true)
    expect(isWebAuthnCancelled(new DOMException('Aborted', 'AbortError'))).toBe(true)
    expect(isWebAuthnCancelled(new DOMException('Invalid', 'InvalidStateError'))).toBe(false)
    expect(isWebAuthnCancelled(new Error('Network failure'))).toBe(false)
    expect(isPasskeyUnavailable(new DOMException('No resident keys', 'NotSupportedError'))).toBe(
      true,
    )
    expect(isPasskeyUnavailable(new DOMException('Cancelled', 'NotAllowedError'))).toBe(false)
  })
})
