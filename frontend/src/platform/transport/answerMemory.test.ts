import { describe, expect, it } from 'vitest'

import { rememberAnswers } from './answerMemory'

function serve(bodies: Record<string, string>) {
  const sent: { url: string; held: string | null; status: number }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    const held = new Headers(init?.headers).get('If-None-Match')
    const etag = `W/"${bodies[url]}"`
    const status = held === etag ? 304 : 200
    sent.push({ url, held, status })
    return new Response(status === 304 ? null : bodies[url], { status, headers: { ETag: etag } })
  }
  return { fetcher, sent }
}

describe('answers this page already holds', () => {
  it('reads an unchanged answer from memory and a changed one from the server', async () => {
    const bodies = { '/mail': 'one' }
    const { fetcher, sent } = serve(bodies)
    const fetchAnswer = rememberAnswers()
    const read = async () => (await fetchAnswer(fetcher, '/mail', { method: 'GET' })).text()

    expect(await read()).toBe('one')
    expect(await read()).toBe('one')
    bodies['/mail'] = 'two'
    expect(await read()).toBe('two')
    expect(await read()).toBe('two')
    expect(sent.map(({ status }) => status)).toEqual([200, 304, 200, 304])
  })

  it('lets go of the answers read longest ago when it holds too much', async () => {
    const { fetcher, sent } = serve({ '/a': 'aaaa', '/b': 'bbbb', '/c': 'cccc' })
    const fetchAnswer = rememberAnswers(16)
    const small = rememberAnswers(8)
    for (const url of ['/a', '/b', '/c', '/a']) await small(fetcher, url, {})
    expect(sent.map(({ held }) => held)).toEqual([null, null, null, null])

    sent.length = 0
    for (const url of ['/a', '/b', '/c', '/a']) await fetchAnswer(fetcher, url, {})
    expect(sent.at(-1)).toEqual({ url: '/a', held: 'W/"aaaa"', status: 304 })
  })

  it('hands on a failure and does not ask with an answer the server withdrew', async () => {
    const statuses = [200, 403, 200]
    const held: (string | null)[] = []
    const fetcher: typeof fetch = async (_url, init) => {
      held.push(new Headers(init?.headers).get('If-None-Match'))
      const status = statuses.shift()
      return new Response(`${status}`, { status, headers: status === 200 ? { ETag: 'W/"x"' } : {} })
    }
    const fetchAnswer = rememberAnswers()
    await fetchAnswer(fetcher, '/mail', {})
    expect((await fetchAnswer(fetcher, '/mail', {})).status).toBe(403)
    await fetchAnswer(fetcher, '/mail', {})
    expect(held).toEqual([null, 'W/"x"', null])
  })
})
