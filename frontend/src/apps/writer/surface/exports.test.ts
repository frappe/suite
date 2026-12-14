import { afterEach, describe, expect, it, vi } from 'vitest'

import type { PictureFetch } from '@/apps/writer/utils/docxexporter'
import type { RequestContext } from '@/platform/transport'

import { downloadDocx, toMarkdown } from './exports'

const docxCalls: { filename: string; fetchPicture: PictureFetch | undefined }[] = []
vi.mock('@/apps/writer/utils/docxexporter', () => ({
  downloadDocxFromHtml: async (
    _html: string,
    filename: string,
    _settings: unknown,
    fetchPicture?: PictureFetch,
  ) => {
    docxCalls.push({ filename, fetchPicture })
  },
}))

afterEach(() => {
  docxCalls.length = 0
  vi.unstubAllGlobals()
})

const shareLink: RequestContext = {
  partition: () => 'link-a',
  scope: () => ({ headers: { 'X-Drive-Links': 'link-a' } }),
}
const credentials = (fetch: (url: string) => Promise<Response>) => ({ fetch, context: shareLink })

const net = vi.hoisted(() => {
  const state = {
    handle: async (_url: URL, _init?: RequestInit) => new Response(null, { status: 404 }),
  }
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) =>
    state.handle(new URL(String(input), window.location.href), init)
  return state
})

function driveServer(readable: readonly string[]) {
  const asked: { url: string; links: string | null }[] = []
  net.handle = async (url, init) => {
    if (url.pathname.startsWith('/api/v2/')) return Response.json({ data: {} })
    asked.push({ url: url.href, links: new Headers(init?.headers).get('X-Drive-Links') })
    const signing = url.pathname.match(/^\/api\/suite\/drive\/nodes\/([^/]+)\/content-url$/)
    if (signing) {
      const node = decodeURIComponent(signing[1]!)
      if (!readable.includes(node))
        return Response.json({ errors: [{ type: 'DriveNotFound' }] }, { status: 404 })
      return Response.json({ data: { url: `https://bucket.example/${node}?sig`, expires: 1 } })
    }
    if (url.origin === 'https://bucket.example')
      return new Response(new Blob(['jpg bytes'], { type: 'image/jpeg' }))
    return new Response(null, { status: 404 })
  }
  return asked
}

describe('Markdown export', () => {
  it('saves a stored picture beside the Markdown and links it by a relative path', async () => {
    const requested: string[] = []
    const fetchMedia = async (url: string) => {
      requested.push(url)
      return new Response(new Blob(['png bytes'], { type: 'image/png' }))
    }

    const { markdown, media } = await toMarkdown(
      '<h1>Plan</h1><p>Some <strong>bold</strong> text.</p><img src="/api/method/suite.writer.api.embed.get?id=pic-1">',
      credentials(fetchMedia),
    )

    expect(markdown).toBe('# Plan\n\nSome **bold** text.\n\n![](images/1.png)')
    expect(requested).toEqual(['/api/method/suite.writer.api.embed.get?id=pic-1'])
    expect(media.map(({ path }) => path)).toEqual(['images/1.png'])
  })

  it('keeps the stored link of a picture it may not read', async () => {
    const refused = async () => new Response('Not found', { status: 404 })
    const src = '/api/method/suite.writer.api.embed.get?id=pic-2'

    const { markdown, media } = await toMarkdown(`<img src="${src}">`, credentials(refused))

    expect(markdown).toBe(`![](${src})`)
    expect(media).toEqual([])
  })

  it('saves a picture inserted from Drive, signing it with the share link and fetching the bytes without it', async () => {
    const asked = driveServer(['pic 4'])
    const noEmbeds = async () => new Response(null, { status: 404 })

    const { markdown, media } = await toMarkdown(
      '<p>Floor plan</p><img src="/api/suite/drive/nodes/pic%204/content" alt="Floor plan.jpg">',
      credentials(noEmbeds),
    )

    expect(markdown).toBe('Floor plan\n\n![Floor plan.jpg](images/1.jpg)')
    expect(media.map(({ path }) => path)).toEqual(['images/1.jpg'])
    expect(asked).toEqual([
      {
        url: `${window.location.origin}/api/suite/drive/nodes/pic%204/content-url`,
        links: 'link-a',
      },
      { url: 'https://bucket.example/pic%204?sig', links: null },
    ])
  })

  it('keeps the Drive address of an inserted picture the reader may not open', async () => {
    driveServer([])
    const src = '/api/suite/drive/nodes/pic-5/content'

    const { markdown, media } = await toMarkdown(
      `<img src="${src}">`,
      credentials(async () => new Response(null, { status: 404 })),
    )

    expect(markdown).toBe(`![](${src})`)
    expect(media).toEqual([])
  })

  it('writes a table as a GitHub-flavoured table with the first row as its heading', async () => {
    const noMedia = async () => new Response(null, { status: 404 })
    const html =
      '<p>Owners</p>' +
      '<table><tbody>' +
      '<tr><th><p>Owner</p></th><th colspan="2"><p>Dates</p></th></tr>' +
      '<tr><td><p>Aanya</p></td><td><p>12 Oct</p></td><td><p>Tue <strong>|</strong> late</p></td></tr>' +
      '<tr><td><p>Ravi</p><p>on leave</p></td><td><p></p></td><td><p>13 Oct</p></td></tr>' +
      '</tbody></table>' +
      '<p>After</p>'

    const { markdown } = await toMarkdown(html, credentials(noMedia))

    expect(markdown).toBe(
      [
        'Owners',
        '',
        '| Owner | Dates |  |',
        '| --- | --- | --- |',
        '| Aanya | 12 Oct | Tue **\\|** late |',
        '| Ravi<br>on leave |  | 13 Oct |',
        '',
        'After',
      ].join('\n'),
    )
  })

  it('fetches a picture inserted from Drive from the URL Drive signs for the reader', async () => {
    const asked = driveServer(['pic-6'])
    await downloadDocx(
      '<p>Plan</p>',
      'Plan',
      {},
      credentials(async () => new Response()),
    )
    const inserted = document.createElement('img')
    inserted.setAttribute('src', '/api/suite/drive/nodes/pic-6/content')

    const picture = await docxCalls[0]!.fetchPicture!(inserted)

    await expect(picture.text()).resolves.toBe('jpg bytes')
    expect(asked.map(({ url, links }) => [url, links])).toEqual([
      [`${window.location.origin}/api/suite/drive/nodes/pic-6/content-url`, 'link-a'],
      ['https://bucket.example/pic-6?sig', null],
    ])
  })
})

describe('DOCX export', () => {
  it('fetches stored pictures with the session credentials and other pictures as the browser would', async () => {
    const credentialed: string[] = []
    const fetchMedia = async (url: string) => {
      credentialed.push(url)
      return new Response(new Blob(['png'], { type: 'image/png' }))
    }
    const plain = vi.fn(async (url: string) => new Response(url))
    vi.stubGlobal('fetch', plain)

    await downloadDocx('<p>Plan</p>', 'Launch: plan', { font_size: 15 }, credentials(fetchMedia))

    expect(docxCalls.map(({ filename }) => filename)).toEqual(['Launch plan.docx'])
    const fetchPicture = docxCalls[0]!.fetchPicture!
    const stored = document.createElement('img')
    stored.setAttribute('src', '/api/method/suite.writer.api.embed.get?id=pic-9')
    const elsewhere = document.createElement('img')
    elsewhere.setAttribute('src', 'https://example.com/logo.png')

    await fetchPicture(stored)
    await fetchPicture(elsewhere)

    expect(credentialed).toEqual(['/api/method/suite.writer.api.embed.get?id=pic-9'])
    expect(plain).toHaveBeenCalledTimes(1)
    expect(plain).toHaveBeenCalledWith('https://example.com/logo.png')
  })

  it('fetches a picture inserted from Drive from the URL Drive signs for the reader', async () => {
    const asked = driveServer(['pic-6'])
    await downloadDocx(
      '<p>Plan</p>',
      'Plan',
      {},
      credentials(async () => new Response()),
    )
    const inserted = document.createElement('img')
    inserted.setAttribute('src', '/api/suite/drive/nodes/pic-6/content')

    const picture = await docxCalls[0]!.fetchPicture!(inserted)

    await expect(picture.text()).resolves.toBe('jpg bytes')
    expect(asked.map(({ url, links }) => [url, links])).toEqual([
      [`${window.location.origin}/api/suite/drive/nodes/pic-6/content-url`, 'link-a'],
      ['https://bucket.example/pic-6?sig', null],
    ])
  })
})
