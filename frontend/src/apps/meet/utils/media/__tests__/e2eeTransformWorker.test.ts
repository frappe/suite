import { afterEach, expect, it, vi } from 'vitest'

import { ed25519KeyPair } from '../e2eePrimitives'

type Frame = { data: ArrayBuffer }
type KeyMessage = {
  type: string
  keyVersion?: number
  meetingSecret?: Uint8Array
  senderId?: number
  senderSigningPrivateKey?: CryptoKey
  senderSigningPubs?: [number, CryptoKey][]
}
type WorkerEvent = {
  data?: KeyMessage
  transformer?: {
    readable: ReadableStream<Frame>
    writable: WritableStream<Frame>
    options: { direction: string; mediaType: string; senderId: number }
  }
}
type Listener = (event: WorkerEvent) => void

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function startWorker(direction: 'send' | 'recv') {
  const listeners = new Map<string, Listener>()
  vi.stubGlobal('self', {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  })
  vi.resetModules()
  await import('../e2eeTransformWorker')
  const input = new TransformStream<Frame, Frame>()
  const output = new TransformStream<Frame, Frame>()
  listeners.get('rtctransform')!({
    transformer: {
      readable: input.readable,
      writable: output.writable,
      options: { direction, mediaType: 'audio', senderId: 0 },
    },
  })
  const writer = input.writable.getWriter()
  const reader = output.readable.getReader()
  return {
    post: (data: KeyMessage) => listeners.get('message')!({ data }),
    write: (data: ArrayBuffer) => writer.write({ data }),
    read: async () => (await reader.read()).value!.data,
  }
}

const context = (keyVersion: number) => ({
  type: 'updateContext',
  meetingSecret: new Uint8Array(32).fill(keyVersion),
  keyVersion,
})
const text = (data: ArrayBuffer) => new TextDecoder().decode(data)
const frame = (value: string) => new TextEncoder().encode(value).buffer

it('sends nothing without a key and keeps receiving when the key changes mid-frame', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const pair = await ed25519KeyPair()
  const sender = await startWorker('send')
  const receiver = await startWorker('recv')
  const sendKey = (version: number) =>
    sender.post({
      ...context(version),
      senderId: 7,
      senderSigningPrivateKey: pair.privateKey,
      senderSigningPubs: [],
    })
  const receiveKey = (version: number) =>
    receiver.post({ ...context(version), senderSigningPubs: [[7, pair.publicKey]] })

  await sender.write(frame('before any key'))
  sendKey(1)
  void sender.write(frame('first'))
  const first = await sender.read()
  expect(text(first)).not.toContain('first')

  receiveKey(1)
  void receiver.write(first)
  await Promise.resolve()
  receiveKey(2)
  receiveKey(3)
  expect(text(await receiver.read())).toBe('first')

  sendKey(3)
  void sender.write(frame('old key'))
  const late = await sender.read()
  void receiver.write(late)
  expect(text(await receiver.read())).toBe('old key')

  await vi.advanceTimersByTimeAsync(500)
  void sender.write(frame('new key'))
  void receiver.write(await sender.read())
  expect(text(await receiver.read())).toBe('new key')

  sender.post({ type: 'wipe' })
  await sender.write(frame('after losing the key'))
  sendKey(4)
  receiveKey(4)
  void sender.write(frame('fourth'))
  void receiver.write(await sender.read())
  expect(text(await receiver.read())).toBe('fourth')
})

it('drops a replayed, altered, cut or wrongly signed frame', async () => {
  const [pair, stranger] = await Promise.all([ed25519KeyPair(), ed25519KeyPair()])
  const sender = await startWorker('send')
  const receiver = await startWorker('recv')
  receiver.post({ ...context(1), senderSigningPubs: [[7, pair.publicKey]] })
  const signAs = ({ privateKey }: CryptoKeyPair) =>
    sender.post({
      ...context(1),
      senderId: 7,
      senderSigningPrivateKey: privateKey,
      senderSigningPubs: [],
    })
  const seal = async (value: string) => {
    void sender.write(frame(value))
    return sender.read()
  }

  signAs(stranger)
  void receiver.write(await seal('signed by someone else'))
  signAs(pair)
  const altered = new Uint8Array(await seal('altered'))
  altered[altered.length - 1] ^= 1
  void receiver.write(altered.buffer)
  void receiver.write((await seal('cut')).slice(0, 40))
  const first = await seal('first')
  void receiver.write(first.slice(0))
  expect(text(await receiver.read())).toBe('first')
  void receiver.write(first)
  void receiver.write(await seal('second'))
  expect(text(await receiver.read())).toBe('second')
})
