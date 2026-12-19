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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isTransport(value: unknown): value is AuthenticatorTransport {
  return (
    value === 'ble' ||
    value === 'hybrid' ||
    value === 'internal' ||
    value === 'nfc' ||
    value === 'usb'
  )
}

function parseAttestation(value: unknown): AttestationConveyancePreference {
  if (value === 'direct' || value === 'enterprise' || value === 'indirect' || value === 'none') {
    return value
  }
  return 'none'
}

function parseUserVerification(value: unknown): UserVerificationRequirement {
  if (value === 'discouraged' || value === 'preferred' || value === 'required') {
    return value
  }
  return 'preferred'
}

function parseResidentKey(value: unknown): ResidentKeyRequirement | undefined {
  if (value === 'discouraged' || value === 'preferred' || value === 'required') {
    return value
  }
  return undefined
}

function parseAttachment(value: unknown): AuthenticatorAttachment | undefined {
  if (value === 'cross-platform' || value === 'platform') {
    return value
  }
  return undefined
}

function parseSelection(value: unknown): AuthenticatorSelectionCriteria | undefined {
  if (!isRecord(value)) return undefined
  return {
    authenticatorAttachment: parseAttachment(value.authenticatorAttachment),
    residentKey: parseResidentKey(value.residentKey),
    requireResidentKey:
      typeof value.requireResidentKey === 'boolean' ? value.requireResidentKey : undefined,
    userVerification:
      typeof value.userVerification === 'string'
        ? parseUserVerification(value.userVerification)
        : undefined,
  }
}

function parsePubKeyCredParams(value: unknown): PublicKeyCredentialParameters[] {
  if (!Array.isArray(value)) {
    return [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ]
  }
  const params: PublicKeyCredentialParameters[] = []
  for (const item of value) {
    if (isRecord(item) && item.type === 'public-key' && typeof item.alg === 'number') {
      params.push({ type: 'public-key', alg: item.alg })
    }
  }
  return params.length > 0
    ? params
    : [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ]
}

function parseDescriptorList(raw: unknown): PublicKeyCredentialDescriptor[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter(isRecord).map((entry) => ({
    type: 'public-key' as const,
    id: base64UrlToUint8Array(String(entry.id ?? '')),
    transports: Array.isArray(entry.transports) ? entry.transports.filter(isTransport) : undefined,
  }))
}

export async function createWebAuthnCredential(
  rawOptions: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const userObj = isRecord(rawOptions.user) ? rawOptions.user : {}
  const rpObj = isRecord(rawOptions.rp) ? rawOptions.rp : {}

  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(String(rawOptions.challenge ?? '')),
    rp: {
      id: typeof rpObj.id === 'string' ? rpObj.id : undefined,
      name: String(rpObj.name ?? 'Frappe Suite'),
    },
    user: {
      id: base64UrlToUint8Array(String(userObj.id ?? '')),
      name: String(userObj.name ?? ''),
      displayName: String(userObj.displayName ?? ''),
    },
    pubKeyCredParams: parsePubKeyCredParams(rawOptions.pubKeyCredParams),
    timeout: typeof rawOptions.timeout === 'number' ? rawOptions.timeout : 60000,
    excludeCredentials: parseDescriptorList(rawOptions.excludeCredentials),
    authenticatorSelection: parseSelection(rawOptions.authenticatorSelection),
    attestation: parseAttestation(rawOptions.attestation),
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

export async function getWebAuthnAssertion(
  rawOptions: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToUint8Array(String(rawOptions.challenge ?? '')),
    rpId: typeof rawOptions.rpId === 'string' ? rawOptions.rpId : undefined,
    timeout: typeof rawOptions.timeout === 'number' ? rawOptions.timeout : 60000,
    allowCredentials: parseDescriptorList(rawOptions.allowCredentials),
    userVerification: parseUserVerification(rawOptions.userVerification),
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
