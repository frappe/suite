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
    const answers = rememberAnswers()
    const read = async () => (await answers.fetch(fetcher, '/mail', { method: 'GET' })).text()

    expect(await read()).toBe('one')
    expect(await read()).toBe('one')
    bodies['/mail'] = 'two'
    expect(await read()).toBe('two')
    expect(await read()).toBe('two')
    expect(sent.map(({ status }) => status)).toEqual([200, 304, 200, 304])
  })

  it('lets go of the answers read longest ago when it holds too much', async () => {
    const letters = ['a', 'b', 'c', 'd', 'e']
    const { fetcher, sent } = serve(Object.fromEntries(letters.map((l) => [l, l.repeat(4)])))
    const answers = rememberAnswers(16)
    const read = (url: string) => answers.fetch(fetcher, url, {})
    for (const url of ['a', 'b', 'c', 'd', 'a', 'e']) await read(url)

    sent.length = 0
    await read('a')
    await read('b')
    expect(sent.map(({ status }) => status)).toEqual([304, 200])
  })

  it('keeps the newer answer when an older question is answered last', async () => {
    const { fetcher, sent } = serve({ '/mail': 'new' })
    const answers = rememberAnswers()
    const old = async () => new Response('old', { headers: { ETag: 'W/"old"' } })
    await answers.fetch(old, '/mail', {})

    let answerLate = (_response: Response) => {}
    const late = new Promise<Response>((resolve) => (answerLate = resolve))
    const slow = answers.fetch(() => late, '/mail', {})
    await answers.fetch(fetcher, '/mail', {})
    answerLate(new Response(null, { status: 304 }))
    expect(await (await slow).text()).toBe('old')

    await answers.fetch(fetcher, '/mail', {})
    expect(sent.at(-1)?.held).toBe('W/"new"')
  })

  it('holds nothing once it is cleared', async () => {
    const { fetcher, sent } = serve({ '/mail': 'one' })
    const answers = rememberAnswers()
    await answers.fetch(fetcher, '/mail', {})
    answers.clear()
    await answers.fetch(fetcher, '/mail', {})
    expect(sent.map(({ held }) => held)).toEqual([null, null])
  })

  it('hands on a failure and does not ask with an answer the server withdrew', async () => {
    const statuses = [200, 403, 200]
    const held: (string | null)[] = []
    const fetcher: typeof fetch = async (_url, init) => {
      held.push(new Headers(init?.headers).get('If-None-Match'))
      const status = statuses.shift()
      return new Response(`${status}`, { status, headers: status === 200 ? { ETag: 'W/"x"' } : {} })
    }
    const answers = rememberAnswers()
    await answers.fetch(fetcher, '/mail', {})
    expect((await answers.fetch(fetcher, '/mail', {})).status).toBe(403)
    await answers.fetch(fetcher, '/mail', {})
    expect(held).toEqual([null, 'W/"x"', null])
  })
})
