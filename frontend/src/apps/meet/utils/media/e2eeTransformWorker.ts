import {
  buildSignedFramePayload,
  decodeFrameHeader,
  deriveFrameKey,
  encodeFrameHeader,
  FRAME_HEADER_FIXED_SIZE,
  FRAME_HEADER_TOTAL,
  FRAME_MAGIC,
  getClearPrefix,
  getClearPrefixSize,
  hasFrameMagic,
  MIN_SIGNED_ENCRYPTED_FRAME_SIZE,
} from './frameCodec'

const REPLAY_WINDOW = 100
const SENDER_SWITCH_DELAY_MS = 500
const RETAINED_KEY_MS = 2000

const SENDER_KEY_CACHE_MAX = 64
const DUMMY_VERIFY_MSG = new Uint8Array(0)
const DUMMY_VERIFY_SIG = new Uint8Array(64)

type EncodedFrame = {
  data: ArrayBuffer
  type?: string
}

type WorkerOptions = {
  direction: 'send' | 'recv'
  meetingSecret?: Uint8Array<ArrayBuffer>
  keyVersion?: number
  senderId: number
  mediaType: string
  senderSigningPrivateKey?: CryptoKey
  senderSigningPubs?: Array<[number, CryptoKey]>
}

type WorkerMessage =
  | { type: 'addSenderSigningPub'; senderId: number; signingPub: CryptoKey }
  | {
      type: 'updateContext'
      meetingSecret: Uint8Array<ArrayBuffer>
      keyVersion: number
      senderId?: number
      senderSigningPrivateKey?: CryptoKey
      senderSigningPubs: Array<[number, CryptoKey]>
    }
  | {
      type: 'prewarm'
      mediaType: string
      senderSigningPubs: Array<[number, CryptoKey]>
    }
  | { type: 'wipe' }

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new Error('SubtleCrypto not available')
  return subtle
}

async function warmSubtleCrypto(): Promise<void> {
  try {
    await getSubtle().digest('SHA-256', new Uint8Array(0))
  } catch {}
}

void warmSubtleCrypto()

class SendState {
  private nextGeneration = 0

  constructor(
    private meetingSecret: Uint8Array<ArrayBuffer>,
    private senderId: number,
    private mediaType: string,
    private signingPrivateKey: CryptoKey,
  ) {}

  updateContext(
    meetingSecret: Uint8Array<ArrayBuffer>,
    signingPrivateKey: CryptoKey,
    senderId = this.senderId,
  ): void {
    this.meetingSecret.fill(0)
    this.senderId = senderId
    this.meetingSecret = meetingSecret
    this.signingPrivateKey = signingPrivateKey
    this.nextGeneration = 0
  }

  async encrypt(frame: EncodedFrame, keyVersion: number): Promise<EncodedFrame | null> {
    const subtle = getSubtle()
    const generation = this.nextGeneration++
    const clearPrefix = getClearPrefix(frame.data, getClearPrefixSize(this.mediaType))
    const key = await deriveFrameKey(this.meetingSecret, this.senderId, this.mediaType, generation)
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
    const header = encodeFrameHeader({
      senderId: this.senderId,
      generation,
      frameType: frame.type,
      keyVersion,
      epochNumber: keyVersion,
      iv,
    })
    const encrypted = await subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: header },
      key,
      frame.data,
    )
    const ciphertext = new Uint8Array(encrypted.byteLength)
    ciphertext.set(new Uint8Array(encrypted))
    const signed = buildSignedFramePayload(header, clearPrefix, FRAME_MAGIC, ciphertext)
    const signature = new Uint8Array(
      await subtle.sign({ name: 'Ed25519' }, this.signingPrivateKey, signed),
    )
    const out = new Uint8Array(
      clearPrefix.byteLength +
        FRAME_MAGIC.byteLength +
        header.byteLength +
        signature.byteLength +
        ciphertext.byteLength,
    )
    out.set(clearPrefix, 0)
    out.set(FRAME_MAGIC, clearPrefix.byteLength)
    out.set(header, clearPrefix.byteLength + FRAME_MAGIC.byteLength)
    out.set(signature, clearPrefix.byteLength + FRAME_MAGIC.byteLength + header.byteLength)
    out.set(
      ciphertext,
      clearPrefix.byteLength + FRAME_MAGIC.byteLength + header.byteLength + signature.byteLength,
    )
    frame.data = out.buffer
    return frame
  }

  wipe(): void {
    this.meetingSecret.fill(0)
  }
}

class RecvState {
  private signingPubs = new Map<number, CryptoKey>()
  private highWaterMark = new Map<string, number>()
  private seenFrames = new Map<string, Set<number>>()
  private frameKeyCache = new Map<string, { generation: number; key: CryptoKey }>()

  constructor(
    private meetingSecret: Uint8Array<ArrayBuffer>,
    initialSigningPubs: Array<[number, CryptoKey]>,
  ) {
    for (const [senderId, pub] of initialSigningPubs) {
      this.signingPubs.set(senderId, pub)
    }
  }

  setSenderSigningPub(senderId: number, signingPub: CryptoKey): void {
    this.signingPubs.set(senderId, signingPub)
  }

  updateContext(
    meetingSecret: Uint8Array<ArrayBuffer>,
    senderSigningPubs: Array<[number, CryptoKey]>,
  ): void {
    this.meetingSecret.fill(0)
    this.meetingSecret = meetingSecret
    for (const [senderId, pub] of senderSigningPubs) {
      this.signingPubs.set(senderId, pub)
    }
    this.highWaterMark.clear()
    this.seenFrames.clear()
    this.frameKeyCache.clear()
  }

  async warmSigningPub(pub: CryptoKey): Promise<void> {
    try {
      await getSubtle().verify({ name: 'Ed25519' }, pub, DUMMY_VERIFY_SIG, DUMMY_VERIFY_MSG)
    } catch {}
  }

  async prewarmFrameKeys(mediaType: string): Promise<void> {
    const senderIds = Array.from(this.signingPubs.keys())
    await Promise.all(
      senderIds.map(async (senderId) => {
        const key = await deriveFrameKey(this.meetingSecret, senderId, mediaType, 0)
        this.cacheFrameKey(senderId, mediaType, 0, key)
      }),
    )
  }

  private cacheFrameKey(
    senderId: number,
    mediaType: string,
    generation: number,
    key: CryptoKey,
  ): void {
    const cacheKey = `${senderId}:${mediaType}`
    const existing = this.frameKeyCache.get(cacheKey)
    if (existing && existing.generation === generation) return
    this.frameKeyCache.set(cacheKey, { generation, key })
    while (this.frameKeyCache.size > SENDER_KEY_CACHE_MAX) {
      const oldestKey = this.frameKeyCache.keys().next().value
      if (oldestKey === undefined) break
      this.frameKeyCache.delete(oldestKey)
    }
  }

  private getCachedFrameKey(
    senderId: number,
    mediaType: string,
    generation: number,
  ): CryptoKey | null {
    const cacheKey = `${senderId}:${mediaType}`
    const entry = this.frameKeyCache.get(cacheKey)
    if (!entry || entry.generation !== generation) return null
    return entry.key
  }

  async decrypt(
    frame: EncodedFrame,
    expectedKeyVersion: number,
    mediaType: string,
  ): Promise<EncodedFrame | null> {
    const subtle = getSubtle()
    const data = new Uint8Array(frame.data)
    const clearPrefixSize = getClearPrefixSize(mediaType)
    if (data.length < clearPrefixSize + MIN_SIGNED_ENCRYPTED_FRAME_SIZE) {
      return null
    }
    const clearPrefix = data.slice(0, clearPrefixSize)
    const magicOffset = clearPrefixSize
    if (!hasFrameMagic(data, magicOffset)) {
      return null
    }
    const frameMagic = data.slice(magicOffset, magicOffset + FRAME_MAGIC.byteLength)
    const headerOffset = magicOffset + FRAME_MAGIC.byteLength
    const headerEnd = headerOffset + FRAME_HEADER_FIXED_SIZE
    const signatureEnd = headerOffset + FRAME_HEADER_TOTAL
    const header = decodeFrameHeader(data.subarray(headerOffset, headerEnd))
    if (
      !header ||
      header.keyVersion !== expectedKeyVersion ||
      header.epochNumber !== expectedKeyVersion
    ) {
      return null
    }
    const signingPub = this.signingPubs.get(header.senderId)
    if (!signingPub) {
      return null
    }
    const headerFixed = new Uint8Array(FRAME_HEADER_FIXED_SIZE)
    headerFixed.set(data.subarray(headerOffset, headerEnd))
    const signature = data.slice(headerEnd, signatureEnd)
    const ciphertext = data.slice(signatureEnd)
    const signed = buildSignedFramePayload(headerFixed, clearPrefix, frameMagic, ciphertext)
    const sigOk = await subtle.verify({ name: 'Ed25519' }, signingPub, signature, signed)
    if (!sigOk || !this.markSeen(header.senderId, mediaType, header.generation)) {
      return null
    }
    const cached = this.getCachedFrameKey(header.senderId, mediaType, header.generation)
    const key =
      cached ??
      (await deriveFrameKey(this.meetingSecret, header.senderId, mediaType, header.generation))
    if (!cached) {
      this.cacheFrameKey(header.senderId, mediaType, header.generation, key)
    }
    try {
      const decrypted = await subtle.decrypt(
        { name: 'AES-GCM', iv: header.iv, additionalData: headerFixed },
        key,
        ciphertext,
      )
      frame.data = decrypted
    } catch {
      return null
    }
    void this.deriveNextFrameKey(header.senderId, mediaType, header.generation)
    return frame
  }

  private async deriveNextFrameKey(
    senderId: number,
    mediaType: string,
    currentGeneration: number,
  ): Promise<void> {
    try {
      const nextGeneration = currentGeneration + 1
      const nextKey = await deriveFrameKey(this.meetingSecret, senderId, mediaType, nextGeneration)
      this.cacheFrameKey(senderId, mediaType, nextGeneration, nextKey)
    } catch {}
  }

  private markSeen(senderId: number, mediaType: string, generation: number): boolean {
    const key = `${senderId}:${mediaType}`
    let seen = this.seenFrames.get(key)
    if (!seen) seen = new Set<number>()
    const hwm = this.highWaterMark.get(key) ?? -1
    if (generation <= hwm - REPLAY_WINDOW || seen.has(generation)) return false
    if (generation > hwm) {
      this.highWaterMark.set(key, generation)
      const pruneAtOrBefore = generation - REPLAY_WINDOW
      for (const seenGeneration of seen) {
        if (seenGeneration <= pruneAtOrBefore) seen.delete(seenGeneration)
      }
    }
    seen.add(generation)
    this.seenFrames.set(key, seen)
    return true
  }

  wipe(): void {
    this.meetingSecret.fill(0)
    this.signingPubs.clear()
    this.highWaterMark.clear()
    this.seenFrames.clear()
    this.frameKeyCache.clear()
  }
}

let recvState: RecvState | null = null
let sendState: SendState | null = null
let activeKeyVersion: number | null = null
let activeMeetingSecret: Uint8Array<ArrayBuffer> | null = null
let activeSenderSigningPrivateKey: CryptoKey | null = null
let activeSenderSigningPubs: Array<[number, CryptoKey]> | null = null
let activeSenderId: number | null = null
let retainedRecvStates: { state: RecvState; keyVersion: number }[] = []
let pendingSwitches: ReturnType<typeof setTimeout>[] = []
let pendingRecvPrewarm: {
  mediaType: string
  senderSigningPubs: Array<[number, CryptoKey]>
} | null = null

async function applyPendingPrewarm(state: RecvState): Promise<void> {
  if (!pendingRecvPrewarm) return
  const { mediaType, senderSigningPubs } = pendingRecvPrewarm
  pendingRecvPrewarm = null
  await Promise.all(senderSigningPubs.map(([, pub]) => state.warmSigningPub(pub)))
  await state.prewarmFrameKeys(mediaType)
}

function updateContext(context: Extract<WorkerMessage, { type: 'updateContext' }>): void {
  if (recvState && activeKeyVersion !== null && context.keyVersion !== activeKeyVersion) {
    const retained = { state: recvState, keyVersion: activeKeyVersion }
    retainedRecvStates.push(retained)
    setTimeout(() => {
      retainedRecvStates = retainedRecvStates.filter((entry) => entry !== retained)
      retained.state.wipe()
    }, RETAINED_KEY_MS)
    recvState = null
  }
  activeKeyVersion = context.keyVersion
  activeMeetingSecret = context.meetingSecret
  activeSenderId = context.senderId ?? activeSenderId
  activeSenderSigningPrivateKey = context.senderSigningPrivateKey ?? null
  activeSenderSigningPubs = context.senderSigningPubs
  if (sendState && context.senderSigningPrivateKey) {
    sendState.updateContext(
      context.meetingSecret,
      context.senderSigningPrivateKey,
      context.senderId,
    )
  }
  if (recvState) {
    recvState.updateContext(context.meetingSecret, context.senderSigningPubs)
  } else {
    pendingRecvPrewarm = {
      mediaType: pendingRecvPrewarm?.mediaType ?? 'video',
      senderSigningPubs: Array.from(
        new Map([...(pendingRecvPrewarm?.senderSigningPubs ?? []), ...context.senderSigningPubs]),
      ),
    }
  }
}

async function decryptRetained(
  frame: EncodedFrame,
  mediaType: string,
): Promise<EncodedFrame | null> {
  for (const { state, keyVersion } of retainedRecvStates) {
    const decrypted = await state.decrypt(frame, keyVersion, mediaType)
    if (decrypted) return decrypted
  }
  return null
}

self.addEventListener('message', (event: MessageEvent<WorkerMessage>) => {
  if (event.data.type === 'addSenderSigningPub') {
    recvState?.setSenderSigningPub(event.data.senderId, event.data.signingPub)
    activeSenderSigningPubs = [
      ...(activeSenderSigningPubs ?? []),
      [event.data.senderId, event.data.signingPub],
    ]
    if (recvState) {
      void recvState.warmSigningPub(event.data.signingPub)
    } else {
      const existing = pendingRecvPrewarm?.senderSigningPubs ?? []
      pendingRecvPrewarm = {
        mediaType: pendingRecvPrewarm?.mediaType ?? 'video',
        senderSigningPubs: [...existing, [event.data.senderId, event.data.signingPub]],
      }
    }
    return
  }
  if (event.data.type === 'prewarm') {
    const incoming = event.data
    if (recvState) {
      void (async () => {
        await Promise.all(
          incoming.senderSigningPubs.map(([, pub]) => recvState?.warmSigningPub(pub)),
        )
        await recvState.prewarmFrameKeys(incoming.mediaType)
      })()
      return
    }
    const merged = new Map<number, CryptoKey>()
    for (const [id, pub] of pendingRecvPrewarm?.senderSigningPubs ?? []) {
      merged.set(id, pub)
    }
    for (const [id, pub] of incoming.senderSigningPubs) {
      merged.set(id, pub)
    }
    pendingRecvPrewarm = {
      mediaType: incoming.mediaType,
      senderSigningPubs: Array.from(merged.entries()),
    }
    return
  }
  if (event.data.type === 'updateContext') {
    const context = event.data
    if (sendState && context.keyVersion !== activeKeyVersion) {
      pendingSwitches.push(
        setTimeout(() => {
          pendingSwitches.shift()
          updateContext(context)
        }, SENDER_SWITCH_DELAY_MS),
      )
    } else {
      updateContext(context)
    }
    return
  }
  if (event.data.type === 'wipe') {
    pendingSwitches.forEach(clearTimeout)
    pendingSwitches = []
    retainedRecvStates.forEach(({ state }) => state.wipe())
    retainedRecvStates = []
    activeSenderId = null
    recvState?.wipe()
    sendState?.wipe()
    recvState = null
    sendState = null
    activeKeyVersion = null
    activeMeetingSecret = null
    activeSenderSigningPrivateKey = null
    activeSenderSigningPubs = null
    pendingRecvPrewarm = null
  }
})

self.addEventListener('rtctransform', (event: Event) => {
  // SAFETY: the browser dispatches rtctransform with readable/writable encoded-frame streams and the options supplied to RTCRtpScriptTransform.
  const transformer = (
    event as Event & {
      transformer: {
        readable: ReadableStream<EncodedFrame>
        writable: WritableStream<EncodedFrame>
        options: WorkerOptions
      }
    }
  ).transformer
  const options = transformer.options
  activeKeyVersion = activeKeyVersion ?? options.keyVersion ?? null
  activeMeetingSecret = activeMeetingSecret ?? options.meetingSecret ?? null
  activeSenderSigningPrivateKey =
    activeSenderSigningPrivateKey ?? options.senderSigningPrivateKey ?? null
  activeSenderSigningPubs = activeSenderSigningPubs ?? options.senderSigningPubs ?? []

  const transform = new TransformStream<EncodedFrame, EncodedFrame>({
    async transform(frame, controller) {
      if (options.direction === 'send') {
        if (!activeSenderSigningPrivateKey || !activeMeetingSecret || activeKeyVersion === null)
          return
        if (!sendState) {
          sendState = new SendState(
            activeMeetingSecret,
            activeSenderId ?? options.senderId,
            options.mediaType,
            activeSenderSigningPrivateKey,
          )
        }
        const encrypted = await sendState.encrypt(frame, activeKeyVersion)
        if (encrypted) controller.enqueue(encrypted)
        return
      }

      if (!activeMeetingSecret || activeKeyVersion === null) return
      const state = (recvState ??= new RecvState(
        activeMeetingSecret,
        activeSenderSigningPubs ?? [],
      ))
      const keyVersion = activeKeyVersion
      await applyPendingPrewarm(state)
      const decrypted =
        (await state.decrypt(frame, keyVersion, options.mediaType)) ??
        (await decryptRetained(frame, options.mediaType))
      if (decrypted) controller.enqueue(decrypted)
    },
  })

  transformer.readable.pipeThrough(transform).pipeTo(transformer.writable)
})
