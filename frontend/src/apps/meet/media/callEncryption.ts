import { translate as __ } from '@/platform/translation'

import { useE2EEState } from '../composables/useE2EEState'
import { isUnknownRecord } from '../types'
import { importEd25519PublicKey } from '../utils/media/e2ee'
import {
  bufferToBase64,
  bytesFromBase64,
  deriveContentKey,
  INFO_CHAT,
  sessionFingerprintOf,
} from '../utils/media/e2eePrimitives'
import { createCallKeys, type CallKey, type CallKeyServer } from './callKeys'
import type { MediaSnapshot, PlatformSdk } from './platformSdk'

type SessionOptions = ConstructorParameters<PlatformSdk['MeetingSession']>[0]
type SigningPubs = [number, CryptoKey][]
type AdoptedKey = CallKey & { signingPubs: Map<number, CryptoKey> }
type Receiver = { worker: Worker; connection?: string; senders: Set<number> }

type OpenedValue =
  string | number | boolean | null | undefined | OpenedValue[] | { [field: string]: OpenedValue }

const SEALED_FIELDS = new Set(['message', 'question', 'text'])
const KEY_WAIT_MS = 10_000

export type CallEncryption = ReturnType<typeof createCallEncryption>

export const canEncryptCalls = () => typeof globalThis.RTCRtpScriptTransform === 'function'

export function createCallEncryption(options: {
  meetingId: string
  participantId: () => string
  server: CallKeyServer
  snapshot: () => MediaSnapshot | undefined
}) {
  const state = useE2EEState()
  const senders = new Map<string, Worker>()
  const receivers = new Map<string, Receiver>()
  const textKeys = new Map<number, CryptoKey>()
  const waiting = new Set<() => void>()
  let current: AdoptedKey | undefined
  let lastPresent = ''
  let closed = false

  const keys = createCallKeys({
    ...options,
    present() {
      const snapshot = options.snapshot()
      if (snapshot?.state !== 'joined' || snapshot.recovery === 'recovering') return undefined
      return new Set(snapshot.participants.map((peer) => peer.subject))
    },
    async onKey(key) {
      const [textKey, fingerprint, signingPubs] = await Promise.all([
        deriveContentKey(key.secret, INFO_CHAT),
        sessionFingerprintOf(key.secret, key.version),
        Promise.all(
          key.members.map(async ({ senderId, signingPubKey }) => {
            const pub = await importEd25519PublicKey(signingPubKey).catch(() => undefined)
            return pub ? ([[senderId, pub]] satisfies SigningPubs) : []
          }),
        ),
      ])
      if (closed) return
      const adopted = { ...key, signingPubs: new Map(signingPubs.flat()) }
      current = key.latest ? adopted : undefined
      textKeys.set(key.version, textKey)
      for (const receiver of receivers.values()) {
        const signingPubs = signingPubsFor(receiver.connection, adopted)
        receiver.senders = new Set(signingPubs.map(([senderId]) => senderId))
        receiver.worker.postMessage({ ...context(adopted), senderSigningPubs: signingPubs })
      }
      if (!key.latest) return
      for (const worker of senders.values()) worker.postMessage(senderContext(adopted))
      state.setContextReady(fingerprint)
      for (const resolve of waiting) resolve()
    },
    onLost() {
      current = undefined
      state.reset()
      for (const worker of senders.values()) worker.postMessage({ type: 'wipe' })
    },
  })

  const context = (key: CallKey) => ({
    type: 'updateContext',
    meetingSecret: key.secret,
    keyVersion: key.version,
  })
  const senderContext = (key: CallKey) => ({
    ...context(key),
    senderId: key.senderId,
    senderSigningPrivateKey: key.signingKey,
    senderSigningPubs: [],
  })

  function signingPubsFor(connection: string | undefined, key = current): SigningPubs {
    const subject = options
      .snapshot()
      ?.participants.find((peer) => peer.connection === connection)?.subject
    if (!key || !subject) return []
    return key.members.flatMap((member) => {
      const pub = key.signingPubs.get(member.senderId)
      return member.userId === subject && pub ? [[member.senderId, pub]] : []
    })
  }

  function transform(
    target: RTCRtpSender | RTCRtpReceiver,
    direction: 'send' | 'recv',
    mediaType: string,
  ) {
    const worker = new Worker(new URL('../utils/media/e2eeTransformWorker.ts', import.meta.url), {
      type: 'module',
    })
    target.transform = new RTCRtpScriptTransform(worker, { direction, mediaType, senderId: 0 })
    return worker
  }

  async function waitFor(ready: () => boolean, timeout: number) {
    if (ready() || closed) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(done, timeout)
      function check() {
        if (ready() || closed) done()
      }
      function done() {
        clearTimeout(timer)
        waiting.delete(check)
        resolve()
      }
      waiting.add(check)
    })
  }

  async function textKey(version: number) {
    if (!textKeys.has(version) && version > (current?.version ?? 0)) {
      await keys.update()
      if (version <= keys.head())
        await waitFor(() => (current?.version ?? 0) >= version, KEY_WAIT_MS)
    }
    return textKeys.get(version)
  }

  async function openText(sealed: string): Promise<string | undefined> {
    const [, version, payload] = /^e2ee:(\d+):(.+)$/.exec(sealed) ?? []
    const key = version && (await textKey(Number(version)))
    if (!key) return
    try {
      const bytes = bytesFromBase64(payload)
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        key,
        bytes.slice(12),
      )
      return new TextDecoder().decode(plain)
    } catch {}
  }

  async function open(value: unknown): Promise<OpenedValue> {
    if (Array.isArray(value)) {
      const items = await Promise.all(value.map(open))
      return items.filter((item) => item !== undefined)
    }
    if (value === null || typeof value === 'boolean' || typeof value === 'number') return value
    if (typeof value === 'string') return value
    if (!isUnknownRecord(value)) return
    const opened: { [field: string]: OpenedValue } = {}
    for (const [field, content] of Object.entries(value)) {
      if (SEALED_FIELDS.has(field) && typeof content === 'string') {
        opened[field] = await openText(content)
        if (opened[field] === undefined) return
      } else {
        opened[field] = await open(content)
        if (field === 'replyTo' && opened[field] === undefined && isUnknownRecord(content))
          opened[field] = {
            messageId: String(content.messageId),
            fromName: String(content.fromName),
            message: __('Earlier encrypted message unavailable'),
          }
      }
    }
    return opened
  }

  return {
    sessionOptions: {
      videoCodec: 'vp9',
      onRtpSender(sender, { source }) {
        const worker = transform(sender, 'send', source === 'mic' ? 'audio' : 'video')
        senders.get(source)?.terminate()
        senders.set(source, worker)
        if (current) worker.postMessage(senderContext(current))
      },
      onRtpReceiver(receiver, { producerId, kind, connection }) {
        const worker = transform(receiver, 'recv', kind)
        receivers.get(producerId)?.worker.terminate()
        const signingPubs = signingPubsFor(connection)
        receivers.set(producerId, {
          worker,
          connection,
          senders: new Set(signingPubs.map(([senderId]) => senderId)),
        })
        if (current) worker.postMessage({ ...context(current), senderSigningPubs: signingPubs })
      },
    } satisfies Partial<SessionOptions>,
    async start(timeout: number) {
      void keys.update()
      await waitFor(() => Boolean(current), timeout)
    },
    update: () => void keys.update(),
    observe: keys.observe,
    snapshotChanged(next: MediaSnapshot) {
      if (next.recovery === 'recovering' || next.state !== 'joined') {
        lastPresent = ''
        return
      }
      const published = new Set(next.publications.map((publication) => publication.id))
      for (const [producerId, receiver] of receivers) {
        if (!published.has(producerId)) {
          receiver.worker.terminate()
          receivers.delete(producerId)
          continue
        }
        for (const [senderId, signingPub] of signingPubsFor(receiver.connection)) {
          if (receiver.senders.has(senderId)) continue
          receiver.senders.add(senderId)
          receiver.worker.postMessage({ type: 'addSenderSigningPub', senderId, signingPub })
        }
      }
      const present = next.participants
        .map((peer) => peer.subject)
        .sort()
        .join()
      if (present === lastPresent) return
      lastPresent = present
      void keys.update()
    },
    async seal(text: string) {
      await waitFor(() => Boolean(current), KEY_WAIT_MS)
      const key = current && textKeys.get(current.version)
      if (!current || !key) throw new Error('No encryption key yet')
      const { version } = current
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(text),
      )
      const bytes = new Uint8Array(iv.length + sealed.byteLength)
      bytes.set(iv)
      bytes.set(new Uint8Array(sealed), iv.length)
      return `e2ee:${version}:${bufferToBase64(bytes)}`
    },
    open,
    close() {
      closed = true
      current = undefined
      keys.close()
      for (const worker of senders.values()) worker.terminate()
      for (const { worker } of receivers.values()) worker.terminate()
      for (const resolve of waiting) resolve()
      state.reset()
    },
  }
}
