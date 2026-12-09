import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { client } from '@/api'

import { fillCopy, PREPARE_MS, PREPARE_TRIES, prepareRestore } from './versions'

vi.mock('@/api', () => ({
  api: { drive: { versions: { create: 'drive.versions.create' } } },
  client: { mutation: vi.fn(async () => ({})) },
}))

type Answer = Response | Error

function page(...answers: Answer[]) {
  const sent: string[] = []
  const fetch = vi.fn(async (url: string) => {
    sent.push(url)
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (!answer) throw new Error('No answer left')
    if (answer instanceof Error) throw answer
    return answer.clone()
  })
  return { sent, page: { nodeId: 'node1', credentials: { context: {}, fetch } } }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => vi.mocked(client.mutation).mockClear())
afterEach(() => vi.useRealTimers())

it('asks the server for the version and keeps the current sheet before handing back its rev', async () => {
  const { page: sheet, sent } = page(json({ rev: 9, label: 'Before restoring “Draft”' }))

  expect(await prepareRestore(sheet, 3)).toEqual({ rev: 9 })
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('node1/sync/versions/3')
  expect(client.mutation).toHaveBeenCalledWith(
    'drive.versions.create',
    { node: 'node1', kind: 'milestone', label: 'Before restoring “Draft”' },
    { silent: true },
  )
})

it('asks again while the server is still preparing the version', async () => {
  vi.useFakeTimers()
  const { page: sheet, sent } = page(json({ rev: null }), json({ rev: null }), json({ rev: 4 }))

  const prepared = prepareRestore(sheet, 3)
  await vi.advanceTimersByTimeAsync(PREPARE_MS * 2)

  expect(await prepared).toEqual({ rev: 4 })
  expect(sent).toHaveLength(3)
})

it('says the version is still being prepared when the server never finishes it', async () => {
  vi.useFakeTimers()
  const { page: sheet, sent } = page(json({ rev: null }))

  const prepared = prepareRestore(sheet, 3)
  await vi.advanceTimersByTimeAsync(PREPARE_MS * PREPARE_TRIES)

  expect(await prepared).toEqual({ refused: 'preparing' })
  expect(sent).toHaveLength(PREPARE_TRIES)
  expect(client.mutation).not.toHaveBeenCalled()
})

it('says the browser is offline when the request cannot reach the server', async () => {
  const { page: sheet } = page(new TypeError('Failed to fetch'))

  expect(await prepareRestore(sheet, 3)).toEqual({ refused: 'offline' })
  expect(client.mutation).not.toHaveBeenCalled()
})

it('fails without keeping a version when the server refuses', async () => {
  const { page: sheet } = page(json({ error: 'forbidden' }, 403))

  expect(await prepareRestore(sheet, 3)).toEqual({ refused: 'failed' })
  expect(client.mutation).not.toHaveBeenCalled()
})

it('says a version from before the sheet moved cannot be restored', async () => {
  const { page: sheet } = page(json({ collab: 'old_version' }, 409))

  expect(await prepareRestore(sheet, 3)).toEqual({ refused: 'old' })
  expect(client.mutation).not.toHaveBeenCalled()
})

it('fills the copy from the version of the sheet it was made from', async () => {
  const { page: sheet, sent } = page(json({ started: true }))

  expect(await fillCopy(sheet, 'node-copy', 3)).toBe('filled')

  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('node-copy/sync/versions/node1/3')
})

it('says when the copy is on the old sync, which the old way fills', async () => {
  const { page: sheet } = page(json({ collab: 'old' }, 409))

  expect(await fillCopy(sheet, 'node-copy', 3)).toBe('old-sync')
})

it('names the reason when the server refuses to fill the copy', async () => {
  const { page: sheet } = page(json({ collab: 'old_version' }, 409), json({ collab: 'busy' }, 409))

  expect(await fillCopy(sheet, 'node-copy', 3)).toEqual({ refused: 'old_version' })
  expect(await fillCopy(sheet, 'node-copy', 3)).toEqual({ refused: 'busy' })
})

it('counts a refusal without a reason as a failure', async () => {
  const { page: sheet } = page(json({ error: 'forbidden' }, 403))

  expect(await fillCopy(sheet, 'node-copy', 3)).toEqual({ refused: 'failed' })
})

it('lets a failure to reach the server through to the caller', async () => {
  const { page: sheet } = page(new TypeError('Failed to fetch'))

  await expect(fillCopy(sheet, 'node-copy', 3)).rejects.toThrow('Failed to fetch')
})
