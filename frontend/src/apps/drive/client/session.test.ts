import { fromAny, fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createTransport, TransportError, type Transport } from '@/platform/transport'

import { announceAccessChange } from './accessChanges'
import { driveLinks } from './links'
import { ACCESS_REFRESH_MS, MEDIA_REFRESH_MS, openDriveDocumentSession } from './session'
import { testClient } from './testClient'

const documentNode = (name: string) => ({
  name,
  title: name,
  kind: 'document',
  parent_node: 'p',
  root: 'r',
  state: 'Active',
  trash_root: null,
  size: 0,
  mime: null,
  url: null,
  content_doctype: 'Presentation',
  content_docname: `doc-${name}`,
  is_template: 0,
  owner: { id: 'Administrator', full_name: 'Administrator', user_image: null, email: null },
  creation: null,
  modified: '2026-09-15',
  content_modified: null,
  access: { role: 40, via_link: null },
})
const code = (index: number) => `S${String(index).padStart(21, '0')}`

function transport(handler: (id: string, input: any) => any): Transport {
  return { request: (operation, input) => Promise.resolve(handler(operation.id, input)) }
}

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('document session credentials', () => {
  it('groups references under the 20-code cap, each group with the document code', async () => {
    const requester = transport((id, input) => (id === 'node_get' ? documentNode(input.node) : {}))
    driveLinks.seed(code(0), 'deck')
    const ids = Array.from({ length: 21 }, (_, index) => `n${index}`)
    ids.forEach((id, index) => driveLinks.seed(code(index + 1), id))
    const session = await openDriveDocumentSession('deck', { client: testClient(requester) })

    const groups = session.credentials.group(ids)

    const sent: string[][] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get('X-Drive-Links')!.split(','))
        return new Response('{}', { status: 200 })
      }),
    )
    for (const group of groups)
      await group.fetch('/api/method/suite.slides.api.composite.composite_group')

    expect(groups.map((group) => group.nodeIds)).toEqual([ids.slice(0, 19), ids.slice(19)])
    expect(sent.map((codes) => [codes[0], codes.length])).toEqual([
      [code(0), 20],
      [code(0), 3],
    ])
    session.dispose()
  })

  it("sends the document's link code to this site, and to no other host", async () => {
    const requester = transport((id, input) => (id === 'node_get' ? documentNode(input.node) : {}))
    driveLinks.seed(code(0), 'deck')
    const session = await openDriveDocumentSession('deck', { client: testClient(requester) })
    const sent = new Map<string, string | null>()
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.set(url, new Headers(init?.headers).get('X-Drive-Links'))
      return new Response('{}', { status: 200 })
    })

    await session.credentials.fetch('/api/suite/drive/nodes/deck/versions/2/content')
    await session.credentials.fetch(`${window.location.origin}/api/suite/drive/nodes/deck/media`)
    await session.credentials.fetch('https://bucket.storage.example/blobs/b1?X-Amz-Signature=abc')

    expect([...sent.values()]).toEqual([code(0), code(0), null])
  })

  it('keeps the link when another host refuses a request that carried no link code', async () => {
    const requester = transport((id, input) => (id === 'node_get' ? documentNode(input.node) : {}))
    driveLinks.seed(code(0), 'deck')
    const session = await openDriveDocumentSession('deck', { client: testClient(requester) })
    const sent: Array<string | null> = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get('X-Drive-Links'))
      return new Response('{}', { status: url.startsWith('https://bucket') ? 410 : 200 })
    })

    await session.credentials.fetch('https://bucket.storage.example/blobs/b1?X-Amz-Signature=abc')
    await session.credentials.fetch('/api/suite/drive/nodes/deck/versions/2/content')

    expect(sent).toEqual([null, code(0)])
  })

  it('asks with every held code, the document code among them, for a manifest', async () => {
    const requester = transport((id, input) => (id === 'node_get' ? documentNode(input.node) : {}))
    driveLinks.seed(code(0), 'deck')
    driveLinks.seed(code(1), 'part-a')
    driveLinks.seed(code(2), 'part-b')
    const session = await openDriveDocumentSession('deck', { client: testClient(requester) })
    const sent: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(new Headers(init?.headers).get('X-Drive-Links')!)
        return new Response('{}', { status: 200 })
      }),
    )

    await session.credentials.fetchHeld('/api/method/suite.slides.api.composite.composite_manifest')

    expect(sent[0]!.split(',').sort()).toEqual([code(0), code(1), code(2)])
    session.dispose()
  })

  it('keeps the document link when a comment is missing, and forgets it when a product request answers 410', async () => {
    const sent: Array<string | null> = []
    const reply = (url: string) => {
      if (url.includes('/nodes/deck'))
        return new Response(JSON.stringify({ data: documentNode('deck') }))
      if (url.includes('/threads/')) {
        return new Response(
          JSON.stringify({ errors: [{ type: 'DriveNotFound', message: 'Missing' }] }),
          { status: 404 },
        )
      }
      return new Response(JSON.stringify({ exc_type: 'DriveLinkExpired' }), { status: 410 })
    }
    const record = async (url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get('X-Drive-Links'))
      return reply(String(url))
    }
    vi.stubGlobal('fetch', vi.fn(record))
    driveLinks.seed(code(0), 'deck')
    const session = await openDriveDocumentSession('deck', {
      client: testClient(createTransport({ fetch: record })),
    })

    await session.comments.reply('missing-thread', 'Hello').catch(() => null)
    await session.credentials.fetch('/api/method/suite.slides.api.composite.composite_manifest')
    await session.credentials.fetch('/api/method/suite.slides.api.composite.composite_manifest')

    expect(sent.slice(-3)).toEqual([code(0), code(0), null])
    session.dispose()
  })
})

describe('document session comments', () => {
  it('sends the id the caller made with a new thread and with a reply', async () => {
    const posted: unknown[] = []
    const requester = transport((id, input) => {
      if (id === 'node_get') {
        return documentNode(input.node)
      }

      if (id === 'node_thread_create' || id === 'thread_comment_create') {
        posted.push([id, input.client_id])
      }

      return {}
    })
    const session = await openDriveDocumentSession('doc', { client: testClient(requester) })

    await session.comments.create('document', 'Hi', undefined, 'thread-made-here')
    await session.comments.reply('thread-1', 'Yes', undefined, 'reply-made-here')

    expect(posted).toEqual([
      ['node_thread_create', 'thread-made-here'],
      ['thread_comment_create', 'reply-made-here'],
    ])
    session.dispose()
  })

  it('moves threads of its own document to new anchors', async () => {
    const moved: unknown[] = []
    const requester = transport((id, input) => {
      if (id === 'node_get') {
        return documentNode(input.node)
      }

      if (id === 'node_threads_reanchor') {
        moved.push(input)
      }

      return { threads: [] }
    })
    const session = await openDriveDocumentSession('doc', { client: testClient(requester) })

    await session.comments.reanchor({ 'thread-1': 'anchor-1' })

    expect(moved).toEqual([{ node: 'doc', anchors: { 'thread-1': 'anchor-1' } }])
    session.dispose()
  })
})

describe('document session panels', () => {
  it('offers a signed-out person only the panels the server would answer, and a signed-in person both', async () => {
    const panelsFor = async (role: number, user: string | null) => {
      const session = await openDriveDocumentSession('deck', {
        signedIn: () => user,
        client: testClient(
          transport((id, input) =>
            id === 'node_get' ? { ...documentNode(input.node), access: { role } } : {},
          ),
        ),
      })
      const { value } = session.panels
      session.dispose()
      return value
    }

    expect(await panelsFor(10, null)).toEqual([])
    expect(await panelsFor(20, null)).toEqual(['comments'])
    expect(await panelsFor(30, null)).toEqual(['comments'])
    expect(await panelsFor(40, null)).toEqual(['comments', 'versions'])
    expect(await panelsFor(10, 'reader@suite.test')).toEqual(['comments', 'versions'])
  })
})

describe('document session visits', () => {
  it("records a visit for the caller's own access, and none when a share link decides it or nobody is signed in", async () => {
    const visits: string[] = []
    const open = (viaLink: string | null, user: string | null = 'owner@suite.test') =>
      openDriveDocumentSession(viaLink ? 'linked' : user ? 'own' : 'public', {
        signedIn: () => user,
        client: testClient(
          transport((id, input) => {
            if (id === 'node_visit') visits.push(input.node)
            return id === 'node_get'
              ? { ...documentNode(input.node), access: { role: 20, via_link: viaLink } }
              : {}
          }),
        ),
      })

    const own = await open(null)
    const linked = await open(`$LINK:${code(1)}`)
    const publicRead = await open(null, null)

    expect(visits).toEqual(['own'])
    own.dispose()
    linked.dispose()
    publicRead.dispose()
  })
})

describe('document session media', () => {
  it('refreshes signed media at ten minutes and keeps a signature-free cache key', async () => {
    vi.useFakeTimers()
    let mediaCalls = 0
    const requester = transport((id) => {
      if (id === 'node_get') return documentNode('root')
      if (id === 'node_media') {
        mediaCalls += 1
        return {
          media: [
            { node: 'm1', url: `/private/files/b7x2k9q4mz/a.png?e=1&s=${mediaCalls}`, expires: 1 },
          ],
        }
      }
      return {}
    })
    const session = await openDriveDocumentSession('root', { client: testClient(requester) })
    const handle = session.media('m1')
    await vi.runAllTicks()
    for (let i = 0; i < 15; i++) await Promise.resolve()
    expect(handle.cacheKey.value).toBe('drive-media:/private/files/b7x2k9q4mz/')
    await vi.advanceTimersByTimeAsync(MEDIA_REFRESH_MS)
    expect(mediaCalls).toBeGreaterThanOrEqual(2)
    expect(handle.cacheKey.value).not.toContain('?')
    session.dispose()
  })

  function row(node: string) {
    return { node, url: `/private/files/b7x2k9q4mz/${node}.png`, expires: 1 }
  }

  async function openedWithHeldRead(
    window?: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  ) {
    const answers: Array<(media: unknown[]) => void> = []
    const failures: Array<(error: unknown) => void> = []
    const requester: Transport = {
      request: (operation) => {
        if (operation.id === 'node_get') {
          return fromPartial(Promise.resolve(documentNode('root')))
        }

        if (operation.id !== 'node_media') {
          return fromPartial(Promise.resolve({}))
        }

        return fromPartial(
          new Promise((resolve, reject) => {
            answers.push((media) => resolve({ media }))
            failures.push(reject)
          }),
        )
      },
    }
    const session = await openDriveDocumentSession('root', {
      client: testClient(requester),
      window,
    })
    return { session, answers, failures }
  }

  describe('a read that fails', () => {
    it.each([
      ['the network', new TypeError('Failed to fetch')],
      ['a server error', new TransportError({ type: 'ServerError', message: 'x', status: 503 })],
      ['a timeout', new TransportError({ type: 'Timeout', message: 'x', status: 408 })],
    ])('leaves a signed picture as it was when %s fails it', async (_reason, error) => {
      const { session, answers, failures } = await openedWithHeldRead()
      const signed = session.media('signed')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      answers[0]([row('signed')])
      await vi.waitFor(() => expect(signed.status.value).toBe('ready'))
      const waiting = session.media('waiting')
      await vi.waitFor(() => expect(answers).toHaveLength(2))

      failures[1](error)
      await new Promise((resolve) => setTimeout(resolve))

      expect(signed.status.value).toBe('ready')
      expect(signed.src.value).toContain('signed.png')
      expect(waiting.status.value).toBe('unanswered')
      session.dispose()
    })

    describe('and is not retried by hand', () => {
      const failed = new TypeError('Failed to fetch')

      beforeEach(() => {
        vi.useFakeTimers()
      })

      afterEach(() => {
        vi.useRealTimers()
      })

      it('reads again well before the ten minute read and settles a picture left waiting', async () => {
        const { session, answers, failures } = await openedWithHeldRead()
        const waiting = session.media('waiting')
        await vi.advanceTimersByTimeAsync(0)

        failures[0](failed)
        await vi.advanceTimersByTimeAsync(30_000)
        answers[1]([row('waiting')])
        await vi.advanceTimersByTimeAsync(0)

        expect(waiting.status.value).toBe('ready')
        session.dispose()
      })

      it('stops the retry when the session is disposed', async () => {
        const { session, answers, failures } = await openedWithHeldRead()
        session.media('waiting')
        await vi.advanceTimersByTimeAsync(0)
        failures[0](failed)
        await vi.advanceTimersByTimeAsync(0)

        session.dispose()
        await vi.advanceTimersByTimeAsync(MEDIA_REFRESH_MS)

        expect(answers).toHaveLength(1)
      })

      it('starts no retry for a read that fails after the session is disposed', async () => {
        const { session, answers, failures } = await openedWithHeldRead()
        session.media('waiting')
        await vi.advanceTimersByTimeAsync(0)

        session.dispose()
        failures[0](failed)
        await vi.advanceTimersByTimeAsync(0)
        await vi.advanceTimersByTimeAsync(MEDIA_REFRESH_MS)

        expect(answers).toHaveLength(1)
      })

      it('waits longer after each read that fails, capped at 30 seconds', async () => {
        const { session, answers, failures } = await openedWithHeldRead()
        session.media('waiting')
        await vi.advanceTimersByTimeAsync(0)
        const gaps: number[] = []

        for (let read = 0; read < 6; read++) {
          failures[read](failed)
          let gap = 0
          while (answers.length === read + 1 && gap < MEDIA_REFRESH_MS) {
            await vi.advanceTimersByTimeAsync(1_000)
            gap += 1_000
          }

          gaps.push(gap)
        }

        expect(gaps[0]).toBeLessThanOrEqual(5_000)
        expect(gaps[3]).toBeGreaterThan(gaps[0])
        expect(gaps).toEqual([...gaps].sort((one, other) => one - other))
        expect(Math.max(...gaps)).toBe(30_000)
        session.dispose()
      })

      it('starts the wait over once a read answers', async () => {
        const { session, answers, failures } = await openedWithHeldRead()
        const waiting = session.media('waiting')
        await vi.advanceTimersByTimeAsync(0)
        for (let read = 0; read < 3; read++) {
          failures[read](failed)
          await vi.advanceTimersByTimeAsync(60_000)
        }

        answers[3]([row('waiting')])
        await vi.advanceTimersByTimeAsync(0)
        void waiting.refresh()
        await vi.advanceTimersByTimeAsync(0)
        failures[4](failed)
        await vi.advanceTimersByTimeAsync(5_000)

        expect(answers).toHaveLength(6)
        session.dispose()
      })
    })

    it('reads again when the browser comes back online', async () => {
      const browser = new EventTarget()
      const { session, answers, failures } = await openedWithHeldRead(browser)
      const waiting = session.media('waiting')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      failures[0](new TypeError('Failed to fetch'))
      await new Promise((resolve) => setTimeout(resolve))

      browser.dispatchEvent(new Event('online'))
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      answers[1]([row('waiting')])

      await vi.waitFor(() => expect(waiting.status.value).toBe('ready'))
      session.dispose()
    })

    it('refuses what it asked about when the server refuses the read', async () => {
      const { session, answers, failures } = await openedWithHeldRead()
      const signed = session.media('signed')
      await vi.waitFor(() => expect(answers).toHaveLength(1))

      failures[0](new TransportError({ type: 'PermissionError', message: 'x', status: 403 }))

      await vi.waitFor(() => expect(signed.status.value).toBe('refused'))
      session.dispose()
    })
  })

  describe('a picture added while a read is in flight', () => {
    it('reads again for it when the read fails', async () => {
      const { session, answers, failures } = await openedWithHeldRead()
      session.media('shown')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      const added = session.media('added')

      failures[0](new TypeError('Failed to fetch'))

      await vi.waitFor(() => expect(answers).toHaveLength(2))
      expect(added.status.value).toBe('loading')
      answers[1]([row('shown'), row('added')])
      await vi.waitFor(() => expect(added.status.value).toBe('ready'))
      session.dispose()
    })

    it('reads again for it, as the answer in flight may be older than the picture', async () => {
      const { session, answers } = await openedWithHeldRead()
      const shown = session.media('shown')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      const added = session.media('added')

      answers[0]([row('shown')])
      await vi.waitFor(() => expect(shown.status.value).toBe('ready'))
      expect(added.status.value).toBe('loading')
      await vi.waitFor(() => expect(answers).toHaveLength(2))

      answers[1]([row('shown'), row('added')])
      await vi.waitFor(() => expect(added.status.value).toBe('ready'))
      expect(added.src.value).toContain('added.png')
      session.dispose()
    })

    it('refuses it once a read begun after it still lacks it', async () => {
      const { session, answers } = await openedWithHeldRead()
      session.media('shown')
      await vi.waitFor(() => expect(answers).toHaveLength(1))
      const added = session.media('added')

      answers[0]([row('shown')])
      await vi.waitFor(() => expect(answers).toHaveLength(2))
      answers[1]([row('shown')])

      await vi.waitFor(() => expect(added.status.value).toBe('refused'))
      expect(answers).toHaveLength(2)
      session.dispose()
    })

    it('still refuses at once a picture the answered read was asked about', async () => {
      const { session, answers } = await openedWithHeldRead()
      const gone = session.media('gone')
      await vi.waitFor(() => expect(answers).toHaveLength(1))

      answers[0]([])

      await vi.waitFor(() => expect(gone.status.value).toBe('refused'))
      await new Promise((resolve) => setTimeout(resolve))
      expect(answers).toHaveLength(1)
      session.dispose()
    })
  })
})

describe('document session access refresh', () => {
  function transportError(type: string, status: number) {
    return new TransportError({ type, message: type, status })
  }

  it('keeps access through network and server errors and refuses on a real answer', async () => {
    vi.useFakeTimers()
    let nextFailure: TransportError | null = null
    const requester: Transport = {
      request: (operation, input) => {
        if (operation.id === 'node_get' && nextFailure) {
          return Promise.reject(nextFailure)
        }

        if (
          !input ||
          typeof input !== 'object' ||
          !('node' in input) ||
          typeof input.node !== 'string'
        )
          throw new Error('Expected a document node input')
        return Promise.resolve(fromAny(documentNode(input.node)))
      },
    }
    const dependencies = {
      client: testClient(requester),
      signedIn: () => 'Administrator',
    }
    const session = await openDriveDocumentSession('root', dependencies)

    const passingFailures = [
      transportError('NetworkError', 0),
      transportError('ServerError', 500),
      transportError('Timeout', 408),
    ]
    for (const error of passingFailures) {
      nextFailure = error
      await vi.advanceTimersByTimeAsync(ACCESS_REFRESH_MS)
      expect(session.state.value).toBe('Active')
      expect(session.access.value.role).toBe(40)
    }

    nextFailure = transportError('DriveNotFound', 404)
    await vi.advanceTimersByTimeAsync(ACCESS_REFRESH_MS)
    expect(session.state.value).toBe('Refused')
    expect(session.access.value).toEqual({})
    session.dispose()
  })

  it('keeps access when signed out elsewhere, so the editor can say so', async () => {
    let nextFailure: TransportError | null = null
    let user: string | null = 'Administrator'
    let refusedCount = 0
    const fakeWindow = new EventTarget()
    const requester: Transport = {
      request: (operation, input) => {
        if (operation.id !== 'node_get' || !nextFailure) {
          if (
            !input ||
            typeof input !== 'object' ||
            !('node' in input) ||
            typeof input.node !== 'string'
          )
            throw new Error('Expected a document node input')
          return Promise.resolve(fromAny(documentNode(input.node)))
        }

        refusedCount += 1
        return Promise.reject(nextFailure)
      },
    }
    const dependencies = {
      client: testClient(requester),
      window: fakeWindow,
      signedIn: () => user,
    }
    const session = await openDriveDocumentSession('root', dependencies)
    user = null
    const refusals = [
      transportError('DriveNotFound', 404),
      transportError('SessionExpired', 401),
      transportError('PermissionError', 403),
    ]
    for (const error of refusals) {
      nextFailure = error
      const refusedBefore = refusedCount
      fakeWindow.dispatchEvent(new Event('focus'))
      await vi.waitFor(() => expect(refusedCount).toBe(refusedBefore + 1))
      await Promise.resolve()
      expect(session.state.value).toBe('Active')
      expect(session.access.value.role).toBe(40)
    }

    user = 'Administrator'
    fakeWindow.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(session.state.value).toBe('Refused'))
    session.dispose()
  })
})

describe('document session access', () => {
  it('Changing sharing makes an open document re-read its own access at once', async () => {
    const roles = [40, 10]
    let reads = 0
    const requester = transport((id, input) => {
      if (id !== 'node_get') return {}
      const role = roles[Math.min(reads, roles.length - 1)]
      reads += 1
      return { ...documentNode(input.node), access: { role, via_link: null } }
    })
    const session = await openDriveDocumentSession('deck', {
      client: testClient(requester),
      window: new EventTarget(),
    })
    expect(reads).toBe(1)
    expect(session.access.value.role).toBe(40)

    announceAccessChange('deck')
    await vi.waitFor(() => expect(session.access.value.role).toBe(10))
    expect(reads).toBe(2)

    announceAccessChange('other-node')
    await Promise.resolve()
    expect(reads).toBe(2)

    session.dispose()
    announceAccessChange('deck')
    await Promise.resolve()
    expect(reads).toBe(2)
  })

  it('a Suite Admin with a Comment grant can share, as the server allows', async () => {
    const requester = transport((id, input) =>
      id === 'node_get'
        ? {
            ...documentNode(input.node),
            access: { role: 20, via_link: null, can_manage: true },
          }
        : {},
    )
    const session = await openDriveDocumentSession('deck', {
      client: testClient(requester),
      window: new EventTarget(),
    })

    expect(session.access.value.role).toBe(20)
    expect(session.canShare.value).toBe(true)
    session.dispose()
  })

  it('refreshAccess with a new token seeds it, re-reads access, and notifies listeners before updating access', async () => {
    const sent: Array<string | null> = []
    let currentRole = 40
    const record = async (_url: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get('X-Drive-Links'))
      return new Response(
        JSON.stringify({
          data: { ...documentNode('deck'), access: { role: currentRole, via_link: null } },
        }),
      )
    }
    vi.stubGlobal('fetch', vi.fn(record))
    driveLinks.seed(code(0), 'deck')
    const session = await openDriveDocumentSession('deck', {
      client: testClient(createTransport({ fetch: record })),
      window: new EventTarget(),
    })
    const events: Array<{ freshRole: number; observedRole: number | undefined }> = []
    const stop = session.onAccessRefresh?.((fresh) => {
      events.push({ freshRole: fresh.role, observedRole: session.access.value.role })
    })

    currentRole = 10
    await session.refreshAccess(code(1))

    expect(sent.at(-1)).toBe(code(1))
    expect(session.access.value.role).toBe(10)
    expect(events).toEqual([{ freshRole: 10, observedRole: 40 }])
    stop?.()
    session.dispose()
  })
})

describe('document session rename', () => {
  it('leaves a refused rename to the header instead of a toast', async () => {
    const feedback = vi.fn()
    const conflict = new TransportError({
      type: 'DriveConflict',
      status: 409,
      message: 'An active Drive node with this title already exists',
      free_title: 'Rates (2)',
    })
    const session = await openDriveDocumentSession('sheet', {
      node: fromPartial(documentNode('sheet')),
      client: testClient(
        {
          request: (operation) =>
            operation.id === 'node_patch.rename'
              ? Promise.reject(conflict)
              : Promise.resolve(fromAny({})),
        },
        feedback,
      ),
    })

    await expect(session.rename('Rates')).rejects.toBe(conflict)
    expect(feedback).not.toHaveBeenCalled()
    expect(session.title.value).toBe('sheet')
    session.dispose()
  })
})
