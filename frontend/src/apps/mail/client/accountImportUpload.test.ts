import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { TransportError } from '@/platform/transport'

import { uploadArchive } from './accountImportUpload'

const CHUNK_BYTES = 8 * 1024 * 1024

type Fault =
  | 'lost answer'
  | 'lost request'
  | 'server error'
  | 'refused'
  | 'busy for 30 seconds'
  | 'busy for an hour'

interface Server {
  held: number
  sent: number[]
  faults: (Fault | undefined)[]
}

const server = vi.hoisted(() => {
  const state: Server = { held: 0, sent: [], faults: [] }
  const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    })
  const refusal = (type: string, status: number, headers: Record<string, string> = {}) =>
    answer({ errors: [{ type, message: type }] }, status, headers)
  globalThis.fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://mail.test')
    if (init.method === 'POST' && url.pathname.endsWith('/account-imports/uploads'))
      return answer({ data: { upload_id: 'u1', received: 0 } })
    const offset = Number(url.searchParams.get('offset'))
    const size = init.body instanceof Blob ? init.body.size : 0
    state.sent.push(offset)
    const fault = state.faults.shift()
    if (fault === 'lost request') throw new TypeError('Failed to fetch')
    if (fault === 'server error') return refusal('ServerError', 502)
    if (fault === 'refused') return refusal('BadRequest', 400)
    if (fault === 'busy for 30 seconds')
      return refusal('RateLimitExceededError', 429, { 'Retry-After': '30' })
    if (fault === 'busy for an hour')
      return refusal('RateLimitExceededError', 429, { 'Retry-After': '3600' })
    if (offset < state.held && state.held === offset + size)
      return answer({ data: { upload_id: 'u1', received: state.held } })
    if (offset !== state.held) return refusal('BadRequest', 400)
    state.held += size
    if (fault === 'lost answer') throw new TypeError('Failed to fetch')
    return answer({ data: { upload_id: 'u1', received: state.held } })
  }
  return state
})

const archive = () => new File([new Uint8Array(CHUNK_BYTES * 2 + 5)], 'mail.tgz')

beforeEach(() => {
  Object.assign(server, { held: 0, sent: [], faults: [] })
  vi.useFakeTimers()
})
afterEach(() => vi.useRealTimers())

async function upload(file: File, signal = new AbortController().signal) {
  const reported: number[] = []
  const done = uploadArchive(file, signal, (percent) => reported.push(percent))
  const settled: Promise<{ id?: string; error?: unknown }> = done.then(
    (id) => ({ id }),
    (error: unknown) => ({ error }),
  )
  await vi.runAllTimersAsync()
  return { ...(await settled), reported }
}

it('sends the archive in chunks, in order, and answers its upload id', async () => {
  const file = archive()

  const { id, reported } = await upload(file)

  expect(id).toBe('u1')
  expect(server.sent).toEqual([0, CHUNK_BYTES, CHUNK_BYTES * 2])
  expect(server.held).toBe(file.size)
  expect(reported).toEqual([49, 99, 100])
})

it('sends a chunk lost in transit again, and carries on from what the server holds', async () => {
  server.faults = [undefined, 'lost answer', undefined, 'lost request', 'server error'] satisfies (
    | Fault
    | undefined
  )[]
  const file = archive()

  const { id } = await upload(file)

  expect(id).toBe('u1')
  expect(server.sent).toEqual([
    0,
    CHUNK_BYTES,
    CHUNK_BYTES,
    CHUNK_BYTES * 2,
    CHUNK_BYTES * 2,
    CHUNK_BYTES * 2,
  ])
  expect(server.held).toBe(file.size)
})

it('waits as long as a busy server asks before sending a chunk again', async () => {
  server.faults = ['busy for 30 seconds'] satisfies Fault[]
  const done = uploadArchive(archive(), new AbortController().signal, () => {})

  await vi.advanceTimersByTimeAsync(29_000)
  expect(server.sent).toEqual([0])
  await vi.advanceTimersByTimeAsync(1_000)
  expect(server.sent.slice(0, 2)).toEqual([0, 0])
  await vi.runAllTimersAsync()
  expect(await done).toBe('u1')
  expect(server.sent).toEqual([0, 0, CHUNK_BYTES, CHUNK_BYTES * 2])
})

it('gives up at once when a busy server asks for a longer wait than a person would sit through', async () => {
  server.faults = ['busy for an hour'] satisfies Fault[]

  const { error } = await upload(archive())

  expect(error).toMatchObject({ status: 429 })
  expect(server.sent).toEqual([0])
})

it('gives up on a chunk the server refuses, or one lost three times', async () => {
  server.faults = ['refused'] satisfies Fault[]
  const refused = await upload(archive())
  expect(refused.error).toBeInstanceOf(TransportError)
  expect(server.sent).toEqual([0])

  Object.assign(server, {
    held: 0,
    sent: [],
    faults: ['lost request', 'lost request', 'server error'] satisfies Fault[],
  })
  const lost = await upload(archive())
  expect(lost.error).toMatchObject({ status: 502 })
  expect(server.sent).toEqual([0, 0, 0])
})

it('stops at once when the upload is cancelled while it waits to send again', async () => {
  server.faults = ['lost request'] satisfies Fault[]
  const controller = new AbortController()
  const done = uploadArchive(archive(), controller.signal, () => {})
  const settled = done.catch((error: unknown) => error)
  await vi.advanceTimersByTimeAsync(0)
  controller.abort()

  expect(await settled).toMatchObject({ name: 'AbortError' })
  await vi.runAllTimersAsync()
  expect(server.sent).toEqual([0])
})
