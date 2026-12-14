import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { api, client } from '@/api'
import { rememberDriveLink } from '@/apps/drive'
import { useSession } from '@/platform/session'
import { TransportError, type Operation } from '@/platform/transport'

import { downloadItems, settledDownload, type DriveDownload } from './downloads'

const server = vi.hoisted(() => {
  const polls: unknown[] = []
  const signed: unknown[] = []
  const started: unknown[] = []
  return { polls, signed, started, calls: 0 }
})
const { saveAs } = vi.hoisted(() => ({ saveAs: vi.fn<(file: Blob, name: string) => void>() }))
vi.mock('file-saver', () => ({ saveAs, default: { saveAs } }))

vi.mock('@/platform/transport', async (original) => {
  const actual = await original<typeof import('@/platform/transport')>()
  return {
    ...actual,
    transport: {
      request: async (operation: Operation, input: { node?: string; download?: boolean }) => {
        if (operation.id === 'node_content_url') {
          server.signed.push(input)
          return { url: `https://bucket.storage.example/${input.node}?sig&save`, expires: 1 }
        }
        if (operation.id === 'download_start') {
          server.started.push(input)
          return { ...preparing, status: 'Failed' }
        }
        if (operation.id !== 'download_get') return {}
        server.calls += 1
        const answer = server.polls.shift()
        if (answer instanceof Error) throw answer
        return answer
      },
    },
  }
})

const preparing: DriveDownload = {
  name: 'download-1',
  title: 'Photos.zip',
  status: 'Preparing',
  delivery: 'Page',
  size: null,
  expires_at: null,
  error: null,
  url: null,
}
const ready: DriveDownload = { ...preparing, status: 'Ready', size: 10, url: '/zip' }
const dropped = () =>
  new TransportError({ type: 'NetworkError', message: 'Failed to fetch', status: 0 })

beforeAll(async () => {
  server.polls = [ready]
  await client.query(api.drive.downloads.get, { download: 'warm-up' })
})
beforeEach(() => {
  server.polls = []
  server.signed = []
  server.started = []
  server.calls = 0
  saveAs.mockClear()
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Waiting for a zip', () => {
  it('survives a dropped connection, says so, and settles when the zip is ready', async () => {
    server.polls = [dropped(), dropped(), ready]
    const connection: boolean[] = []

    const settling = settledDownload(preparing, { onConnection: (on) => connection.push(on) })
    await vi.advanceTimersByTimeAsync(2000 + 2000 + 4000)

    await expect(settling).resolves.toMatchObject({ status: 'Ready', url: '/zip' })
    expect(server.calls).toBe(3)
    expect(connection).toEqual([false, true])
  })

  it('fails at once when the download is gone', async () => {
    server.polls = [new TransportError({ type: 'DriveNotFound', message: 'Gone', status: 404 })]

    const settling = settledDownload(preparing)
    const failed = expect(settling).rejects.toMatchObject({ status: 404 })
    await vi.advanceTimersByTimeAsync(2000)

    await failed
    expect(server.calls).toBe(1)
  })

  it('stops waiting when the user signs out', async () => {
    server.polls = Array(10).fill(preparing)

    const settling = settledDownload(preparing)
    const stopped = expect(settling).rejects.toBeDefined()
    await vi.advanceTimersByTimeAsync(2000)
    await useSession().logout()
    await vi.advanceTimersByTimeAsync(10_000)

    await stopped
    expect(server.calls).toBe(1)
  })
})

describe('Downloading one file', () => {
  let assign: ReturnType<typeof vi.fn>
  beforeEach(() => {
    assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('goes to the content route for a file the viewer holds in their own right', async () => {
    await downloadItems([{ name: 'n1', title: 'Plan.pdf', kind: 'file', access: { role: 10 } }])
    expect(assign).toHaveBeenCalledWith('/api/suite/drive/nodes/n1/content?download=1')
    expect(server.signed).toEqual([])
  })

  it('goes to a signed download URL for a file held through a share link', async () => {
    await downloadItems([
      { name: 'n2', title: 'Plan.pdf', kind: 'file', access: { role: 10, via_link: '$LINK:a' } },
    ])
    expect(server.signed).toEqual([{ node: 'n2', download: true }])
    expect(assign).toHaveBeenCalledWith('https://bucket.storage.example/n2?sig&save')
  })
})

describe('Downloading one document', () => {
  let assign: ReturnType<typeof vi.fn>
  let asked: Request[]
  const answer = (response: () => Response) => {
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      asked.push(new Request(new URL(url, window.location.href), init))
      return response()
    })
  }
  beforeEach(() => {
    asked = []
    assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('saves the export under the name the server gave it, asking with the share link the guest holds', async () => {
    rememberDriveLink('D000000000000000000001', 'doc-1')
    answer(
      () =>
        new Response('<h1>Plan</h1>', {
          headers: {
            'Content-Type': 'text/html',
            'Content-Disposition':
              "attachment; filename=Plan.html; filename*=UTF-8''Pl%C3%A1n.html",
          },
        }),
    )

    await downloadItems([
      { name: 'doc-1', title: 'Plán', kind: 'document', access: { role: 10, via_link: '$LINK:a' } },
    ])

    expect(asked.map((request) => request.url)).toEqual([
      `${window.location.origin}/api/suite/drive/nodes/doc-1/content?download=1`,
    ])
    expect(asked[0]!.headers.get('X-Drive-Links')).toContain('D000000000000000000001')
    expect(saveAs).toHaveBeenCalledOnce()
    const [saved, name] = saveAs.mock.calls[0]!
    expect(name).toBe('Plán.html')
    await expect(saved.text()).resolves.toBe('<h1>Plan</h1>')
    expect(server.signed).toEqual([])
    expect(assign).not.toHaveBeenCalled()
  })

  it('zips a document that has no export, as it would among other items', async () => {
    answer(() => Response.json({ errors: [{ type: 'DriveConflict' }] }, { status: 409 }))

    await downloadItems([{ name: 'sheet-1', title: 'Budget', kind: 'document' }])

    expect(server.started).toEqual([{ nodes: ['sheet-1'] }])
    expect(saveAs).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })
})
