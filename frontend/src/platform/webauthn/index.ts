export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined' &&
    typeof navigator.credentials.create === 'function' &&
    typeof navigator.credentials.get === 'function'
  )
}

export function isWebAuthnCancelled(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === 'NotAllowedError' || error.name === 'AbortError')
  )
}

export function isPasskeyUnavailable(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotSupportedError'
}

export function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/')
  const padding = (4 - (padded.length % 4)) % 4
  const binary = atob(padded + '='.repeat(padding))
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

interface JsonDescriptor {
  type: 'public-key'
  id: string
}

interface JsonCreationOptions extends Omit<
  PublicKeyCredentialCreationOptions,
  'challenge' | 'user' | 'excludeCredentials'
> {
  challenge: string
  user: { id: string; name: string; displayName: string }
  excludeCredentials?: JsonDescriptor[]
}

interface JsonRequestOptions extends Omit<
  PublicKeyCredentialRequestOptions,
  'challenge' | 'allowCredentials'
> {
  challenge: string
  allowCredentials?: JsonDescriptor[]
}

function decodeDescriptor(entry: JsonDescriptor): PublicKeyCredentialDescriptor {
  return { ...entry, id: base64UrlToUint8Array(entry.id) }
}

export async function createWebAuthnCredential(
  rawOptions: unknown,
): Promise<Record<string, unknown>> {
  // SAFETY: Suite's own server builds these with py_webauthn, which follows the WebAuthn JSON format.
  const options = rawOptions as JsonCreationOptions
  const publicKey: PublicKeyCredentialCreationOptions = {
    ...options,
    challenge: base64UrlToUint8Array(options.challenge),
    user: { ...options.user, id: base64UrlToUint8Array(options.user.id) },
    excludeCredentials: options.excludeCredentials?.map(decodeDescriptor),
  }

  const credential = await navigator.credentials.create({ publicKey })
  if (
    !(credential instanceof PublicKeyCredential) ||
    !(credential.response instanceof AuthenticatorAttestationResponse)
  ) {
    throw new Error('WebAuthn registration returned no credential')
  }
  const response = credential.response
  const transports =
    typeof response.getTransports === 'function' ? response.getTransports() : undefined

  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      attestationObject: arrayBufferToBase64Url(response.attestationObject),
      transports,
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  }
}

export async function getWebAuthnAssertion(rawOptions: unknown): Promise<Record<string, unknown>> {
  // SAFETY: Suite's own server builds these with py_webauthn, which follows the WebAuthn JSON format.
  const options = rawOptions as JsonRequestOptions
  const publicKey: PublicKeyCredentialRequestOptions = {
    ...options,
    challenge: base64UrlToUint8Array(options.challenge),
    allowCredentials: options.allowCredentials?.map(decodeDescriptor),
  }

  const credential = await navigator.credentials.get({ publicKey })
  if (
    !(credential instanceof PublicKeyCredential) ||
    !(credential.response instanceof AuthenticatorAssertionResponse)
  ) {
    throw new Error('WebAuthn authentication returned no assertion')
  }
  const response = credential.response

  return {
    id: credential.id,
    rawId: arrayBufferToBase64Url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
    response: {
      clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
      authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
      signature: arrayBufferToBase64Url(response.signature),
      userHandle: response.userHandle ? arrayBufferToBase64Url(response.userHandle) : null,
    },
    clientExtensionResults: credential.getClientExtensionResults(),
  }
}
