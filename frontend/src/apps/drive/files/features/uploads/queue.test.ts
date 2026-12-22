import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSession } from '@/platform/session'
import { transport } from '@/platform/transport'

import {
  createUploadQueue,
  RETRY_FOR_MS,
  uploadQueue,
  uploadTargetOf,
  type UploadPrompts,
  type UploadQueue,
} from './queue'
import {
  createUploadRecords,
  RECORD_LIFETIME_MS,
  type UploadOwner,
  type UploadRecord,
  type UploadRecords,
} from './records'
import { FolderReadError } from './sources'

const { fromAny, fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const drive = vi.hoisted(() => {
  const MiB = 1024 * 1024
  type Node = { name: string; title: string; kind: string; parent: string | null; size: number }
  type Session = {
    parent: string
    filename: string
    size: number
    replaces?: string
    received: number
    direct?: boolean
  }
  const state = {
    nodes: new Map<string, Node>(),
    sessions: new Map<string, Session>(),
    usage: { used: 0, quota: 0 },
    createLimit: Infinity,
    fileLimit: Infinity,
    chunkOffsets: fromPartial<number[]>([]),
    finished: fromPartial<Array<Record<string, unknown>>>([]),
    direct: false,
    posts: fromPartial<Array<{ url: string; fields: string[]; size: number }>>([]),
    creates: 0,
    before: fromPartial<((method: string, path: string) => Promise<void> | void) | null>(null),
    bodyLimit: Infinity,
    drop: fromPartial<
      ((method: string, path: string, body: string) => 'network' | number | Response | null) | null
    >(null),
    bucketDrop: fromPartial<(() => number | null) | null>(null),
    lose: fromPartial<((method: string, path: string, body: string) => boolean) | null>(null),
    nextId: 0,
  }
  const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status })
  const refuse = (status: number, error: Record<string, unknown>) =>
    new Response(JSON.stringify({ errors: [error] }), { status })
  const row = ({ parent, ...node }: Node) => ({
    ...node,
    parent_node: parent,
    root: 'root',
    state: 'Active',
    trash_root: null,
    trashed_at: null,
    mime: null,
    url: null,
    content_doctype: null,
    content_docname: null,
    is_template: 0,
    owner: {
      id: 'owner@example.com',
      full_name: 'Owner',
      user_image: null,
      email: null,
      is_guest: false,
    },
    creation: null,
    modified: new Date(Date.now() + state.nextId++).toISOString(),
    content_modified: null,
    access: { role: 40, via_link: null },
  })
  const taken = (parent: string, title: string) =>
    [...state.nodes.values()].find((node) => node.parent === parent && node.title === title)
  const freeTitle = (parent: string, title: string) => {
    const dot = title.lastIndexOf('.')
    const [stem, ext] = dot > 0 ? [title.slice(0, dot), title.slice(dot)] : [title, '']
    for (let index = 1; ; index++) {
      const candidate = `${stem} (${index})${ext}`
      if (!taken(parent, candidate)) return candidate
    }
  }
  const conflict = (parent: string, title: string) =>
    refuse(409, {
      type: 'DriveConflict',
      message: `${title} exists`,
      free_title: freeTitle(parent, title),
    })
  const add = (node: Omit<Node, 'name'>) => {
    const created = { ...node, name: `n${state.nextId++}` }
    state.nodes.set(created.name, created)
    return created
  }

  globalThis.fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    const parsed = new URL(String(url), 'http://drive.test')
    const path = parsed.pathname.replace('/api/suite/drive/', '')
    const method = init.method ?? 'GET'
    await state.before?.(method, path)
    const body = typeof init.body === 'string' ? init.body : ''
    const dropped = state.drop?.(method, path, body)
    if (dropped instanceof Response) return dropped
    if (dropped === 'network') throw new TypeError('Failed to fetch')
    if (typeof dropped === 'number') return new Response('Busy', { status: dropped })
    if (init.body instanceof Blob && init.body.size > state.bodyLimit)
      return new Response('<html>413 Request Entity Too Large</html>', { status: 413 })
    const response = await answer(parsed, path, method, init)
    if (state.lose?.(method, path, body)) throw new TypeError('Failed to fetch')
    return response
  }

  const answer = async (parsed: URL, path: string, method: string, init: RequestInit) => {
    const json = () =>
      fromPartial<Record<string, string & number>>(JSON.parse(String(init.body ?? '{}')))
    let match: RegExpMatchArray | null
    if (method === 'GET' && (match = path.match(/^roots\/([^/]+)\/usage$/))) {
      return ok({
        used_bytes: state.usage.used,
        reserved_bytes: 0,
        quota_bytes: null,
        effective_quota: state.usage.quota,
      })
    }
    if (method === 'GET' && (match = path.match(/^nodes\/([^/]+)\/children$/))) {
      const rows = [...state.nodes.values()].flatMap((node) =>
        node.parent === match![1] ? [row(node)] : [],
      )
      return ok({ rows, next_cursor: null })
    }
    if (method === 'POST' && path === 'nodes') {
      const body = json()
      if (taken(body.parent_node, body.title)) return conflict(body.parent_node, body.title)
      return ok(row(add({ title: body.title, kind: body.kind, parent: body.parent_node, size: 0 })))
    }
    if (method === 'POST' && path === 'uploads') {
      const body = json()
      if (!body.replaces && taken(body.parent_node, body.filename))
        return conflict(body.parent_node, body.filename)
      if (body.size > state.fileLimit) {
        return refuse(422, {
          type: 'DriveFileTooLarge',
          message: `Files can be up to ${state.fileLimit} B. This one is ${body.size} B.`,
        })
      }
      const free = state.usage.quota ? state.usage.quota - state.usage.used : Infinity
      if (body.size > Math.min(free, state.createLimit)) {
        return refuse(413, { type: 'DriveOverQuota', message: 'This Drive is full.' })
      }
      const id = `u${state.nextId++}`
      state.creates += 1
      state.sessions.set(id, {
        parent: body.parent_node,
        filename: body.filename,
        size: body.size,
        replaces: body.replaces,
        received: 0,
        direct: state.direct,
      })
      if (state.direct) {
        return ok({
          mode: 'direct',
          upload_id: id,
          url: 'https://bucket.test/',
          fields: { key: `uploads/${id}`, policy: 'p' },
        })
      }
      return ok({ mode: 'chunked', upload_id: id })
    }
    if (method === 'PUT' && (match = path.match(/^uploads\/([^/]+)\/chunk$/))) {
      const session = state.sessions.get(match[1]!)
      if (!session)
        return refuse(404, {
          type: 'DriveNotFound',
          message: 'Drive upload session was not found or has expired',
        })
      const offset = Number(parsed.searchParams.get('offset'))
      if (offset > session.received)
        return refuse(409, { type: 'DriveConflict', message: 'Offset ahead' })
      if (
        !(init.body instanceof Blob) ||
        new Headers(init.headers).get('Content-Type') !== 'application/octet-stream'
      ) {
        return refuse(400, { type: 'ValidationError', message: 'A chunk is a raw body' })
      }
      if (init.body.size > 16 * MiB)
        return refuse(413, { type: 'ValidationError', message: 'Chunk too large' })
      if (init.body.size) state.chunkOffsets.push(offset)
      session.received = Math.max(session.received, offset + init.body.size)
      return ok({ upload_id: match[1], received: session.received })
    }
    if (method === 'POST' && (match = path.match(/^uploads\/([^/]+)\/finish$/))) {
      const session = state.sessions.get(match[1]!)!
      const body = json()
      if (!session.size)
        return refuse(417, { type: 'ValidationError', message: 'Upload session has no data' })
      if (session.received !== session.size)
        return refuse(409, { type: 'DriveConflict', message: 'Bytes missing' })
      if (body.replaces) {
        const node = state.nodes.get(body.replaces)!
        node.size = session.size
        state.finished.push({ ...body, session: match[1] })
        state.sessions.delete(match[1]!)
        return ok(row(node))
      }
      if (taken(body.parent_node, body.title)) return conflict(body.parent_node, body.title)
      state.finished.push({ ...body, session: match[1] })
      state.sessions.delete(match[1]!)
      state.usage.used += session.size
      return ok(
        row(add({ title: body.title, kind: 'file', parent: body.parent_node, size: session.size })),
      )
    }
    return refuse(404, { type: 'NotFound', message: `${method} ${path}` })
  }

  type UploadProgressTarget = { onprogress: ((event: { loaded: number }) => void) | null }
  class FakeXHR {
    status = 0
    responseText = ''
    upload: UploadProgressTarget = { onprogress: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    private url = ''
    open(_method: string, url: string) {
      this.url = url
    }
    abort() {}
    send(form: FormData) {
      const names = [...form.keys()]
      const bytes = form.get('file')
      if (!(bytes instanceof Blob)) throw new Error('An upload must contain a file blob')
      const id = String(form.get('key')).replace('uploads/', '')
      setTimeout(() => {
        const droppedAt = state.bucketDrop?.() ?? null
        if (droppedAt !== null) {
          this.upload.onprogress?.({ loaded: droppedAt })
          this.onerror?.()
          return
        }
        state.posts.push({ url: this.url, fields: names, size: bytes.size })
        this.upload.onprogress?.({ loaded: Math.floor(bytes.size / 2) })
        this.upload.onprogress?.({ loaded: bytes.size })
        const session = state.sessions.get(id)
        if (session) session.received = bytes.size
        this.status = 204
        this.onload?.()
      }, 0)
    }
  }
  globalThis.XMLHttpRequest = fromPartial<typeof XMLHttpRequest>(FakeXHR)

  return {
    state,
    MiB,
    reset() {
      state.nodes.clear()
      state.sessions.clear()
      state.usage = { used: 0, quota: 0 }
      state.createLimit = Infinity
      state.fileLimit = Infinity
      state.chunkOffsets = []
      state.finished = []
      state.direct = false
      state.posts = []
      state.creates = 0
      state.before = null
      state.bodyLimit = Infinity
      state.drop = null
      state.bucketDrop = null
      state.lose = null
      state.nodes.set('folder', {
        name: 'folder',
        title: 'Folder',
        kind: 'folder',
        parent: 'root',
        size: 0,
      })
    },
    add,
    titlesIn(parent: string) {
      return [...state.nodes.values()]
        .flatMap((node) => (node.parent === parent ? [node.title] : []))
        .sort()
    },
  }
})

const target = { parent: 'folder', root: 'root' }
const file = (name: string, size: number, lastModified = 1000) =>
  new File([new Uint8Array(size).map((_, index) => index % 251)], name, { lastModified })

const ME: UploadOwner = { user: 'me@example.com', link: null }

function memoryRecords(): UploadRecords & { all: Map<string, UploadRecord> } {
  const all = new Map<string, UploadRecord>()
  return {
    all,
    load: async () => [...all.values()],
    save: async (record) => void all.set(record.upload_id, { ...record, owner: ME }),
    remove: async (id) => void all.delete(id),
    clear: async () => all.clear(),
  }
}

const stored = (upload_id: string, size: number, fields: Partial<UploadRecord> = {}) => ({
  upload_id,
  mode: 'chunked' as const,
  parent: 'folder',
  name: 'draft.bin',
  size,
  lastModified: 4242,
  bytesSent: 0,
  createdAt: Date.now(),
  touchedAt: Date.now(),
  ...fields,
})

function prompts(overrides: Partial<UploadPrompts> = {}): UploadPrompts & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    collision: async (input) => {
      asked.push(`collision:${input.title}`)
      return { action: 'keep-both', applyToAll: false }
    },
    folderCollision: async ({ title }) => {
      asked.push(`folder:${title}`)
      return 'keep-both'
    },
    quota: async ({ fitting, count }) => {
      asked.push(`quota:${fitting}/${count}`)
      return 'fit'
    },
    pickFile: async () => null,
    ...overrides,
  }
}

async function until(check: () => boolean, what = 'condition') {
  for (let tries = 0; tries < 400; tries++) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const settled = (queue: UploadQueue) =>
  until(
    () =>
      queue.entries.value.every(
        (entry) => !['queued', 'checking', 'uploading', 'reconnecting'].includes(entry.state),
      ),
    'the queue to settle',
  )

beforeEach(() => drive.reset())
afterEach(() => {
  vi.restoreAllMocks()
  useSession().expire()
  document.cookie = 'user_id=Guest; path=/'
})

describe('Drive upload queue', () => {
  it('forgets restored uploads when the signed-in identity changes without logout', async () => {
    const session = useSession()
    document.cookie = 'user_id=alice%40example.com; path=/'
    const request = vi
      .spyOn(transport, 'request')
      .mockResolvedValue({ name: 'alice@example.com', roles: [] })
    await session.refresh()
    const records = createUploadRecords()
    await records.clear()
    await records.save(stored('alice-direct', 4, { mode: 'direct' }))
    const queue = uploadQueue()
    await queue.restore()
    expect(queue.entries.value.map((entry) => entry.title)).toEqual(['draft.bin'])
    const id = queue.entries.value[0]!.id

    session.expire()
    document.cookie = 'user_id=bob%40example.com; path=/'
    request.mockResolvedValue({ name: 'bob@example.com', roles: [] })
    await session.refresh()
    expect(queue.entries.value).toEqual([])
    await queue.resume(id)

    expect(queue.entries.value).toEqual([])
    expect(drive.state.creates).toBe(0)
    session.expire()
    await queue.forget()
    request.mockRestore()
    document.cookie = 'user_id=Guest; path=/'
  })

  it('does not recreate entries from a record load that finishes after forgetting', async () => {
    const records = memoryRecords()
    let release!: (records: UploadRecord[]) => void
    records.load = () =>
      new Promise((resolve) => {
        release = resolve
      })
    const queue = createUploadQueue({ records })
    const restoring = queue.restore()
    await until(() => typeof release === 'function')
    await queue.forget()
    release([{ ...stored('stale', 4), owner: ME }])
    await restoring
    expect(queue.entries.value).toEqual([])
  })

  it('does not transfer or persist an upload whose session opens after forgetting', async () => {
    const records = memoryRecords()
    const queue = createUploadQueue({ records })
    let release!: () => void
    let opened = false
    drive.state.before = (method, path) => {
      if (method === 'POST' && path === 'uploads') {
        opened = true
        return new Promise((resolve) => {
          release = resolve
        })
      }
    }
    await queue.uploadFiles([{ file: file('private.txt', 4) }], target)
    await until(() => opened)
    await queue.forget()
    release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(drive.state.finished).toEqual([])
    expect(records.all.size).toBe(0)
    expect(queue.entries.value).toEqual([])
    drive.state.before = null
    await queue.uploadFiles([{ file: file('new-account.txt', 4) }], target)
    await settled(queue)
    expect(drive.titlesIn('folder')).toEqual(['new-account.txt'])
  })

  it('cancels the current transfer before it can finish after forgetting', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    let release!: () => void
    let sending = false
    drive.state.before = (method, path) => {
      if (method === 'PUT' && path.includes('/chunk')) {
        sending = true
        return new Promise((resolve) => {
          release = resolve
        })
      }
    }
    await queue.uploadFiles([{ file: file('in-flight.txt', 4) }], target)
    await until(() => sending)
    await queue.forget()
    release()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(drive.state.finished).toEqual([])
    expect(queue.entries.value).toEqual([])
  })

  it('uploads a batch, asks about a taken title, and keeps both', async () => {
    drive.add({ title: 'report.pdf', kind: 'file', parent: 'folder', size: 3 })
    const queue = createUploadQueue({ records: memoryRecords() })
    const asked = prompts()
    queue.setPrompts(asked)

    await queue.uploadFiles(
      [{ file: file('report.pdf', 10) }, { file: file('notes.txt', 20) }],
      target,
    )
    await settled(queue)

    expect(asked.asked).toEqual(['collision:report.pdf'])
    expect(drive.titlesIn('folder')).toEqual(['notes.txt', 'report (1).pdf', 'report.pdf'])
    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['done', 'done'])
    expect(queue.indicator.value).toMatchObject({ fraction: 1, tone: 'done' })
  })

  it('asks once when the user applies a choice to the whole batch, and replaces in place', async () => {
    const a = drive.add({ title: 'a.txt', kind: 'file', parent: 'folder', size: 1 })
    const b = drive.add({ title: 'b.txt', kind: 'file', parent: 'folder', size: 1 })
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    const asked = prompts({
      collision: async (input) => {
        asked.asked.push(`collision:${input.title}:${input.canReplace}:${input.batch}`)
        return { action: 'replace', applyToAll: true }
      },
    })
    queue.setPrompts(asked)

    await queue.uploadFiles([{ file: file('a.txt', 5) }, { file: file('b.txt', 7) }], target)
    await settled(queue)

    expect(asked.asked).toEqual(['collision:a.txt:true:true'])
    expect(drive.titlesIn('folder')).toEqual(['a.txt', 'b.txt'])
    expect([drive.state.nodes.get(a.name)!.size, drive.state.nodes.get(b.name)!.size]).toEqual([
      5, 7,
    ])
  })

  it('starts a file once while its title question waits and other files finish', async () => {
    drive.add({ title: 'report.pdf', kind: 'file', parent: 'folder', size: 3 })
    const queue = createUploadQueue({ records: memoryRecords() })
    const asked = prompts({
      collision: async (input) => {
        asked.asked.push(`collision:${input.title}`)
        await until(() => queue.entries.value[1]?.state === 'done', 'the other file')
        return { action: 'keep-both', applyToAll: false }
      },
    })
    queue.setPrompts(asked)

    await queue.uploadFiles(
      [{ file: file('report.pdf', 10) }, { file: file('notes.txt', 20) }],
      target,
    )
    await settled(queue)

    expect(asked.asked).toEqual(['collision:report.pdf'])
    expect(drive.titlesIn('folder')).toEqual(['notes.txt', 'report (1).pdf', 'report.pdf'])
  })

  it('sends a large file in chunks one after another, from 2 MiB and doubling on a fast link', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('video.mp4', 16 * drive.MiB + 5) }], target)
    await settled(queue)

    expect(drive.state.chunkOffsets).toEqual([0, 2, 6, 14].map((mib) => mib * drive.MiB))
    expect(drive.titlesIn('folder')).toEqual(['video.mp4'])
  })

  it('halves a chunk a proxy refuses as too large, and the queue goes on', async () => {
    drive.state.bodyLimit = 3 * drive.MiB
    const queue = createUploadQueue({ records: memoryRecords() })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('video.mp4', 8 * drive.MiB) }], target)
    await settled(queue)

    expect(drive.state.chunkOffsets).toEqual([0, 2, 4, 6].map((mib) => mib * drive.MiB))
    expect(queue.entries.value[0]!.state).toBe('done')
    expect(queue.state.halted).toBeNull()
  })

  it('offers to upload what fits when the root is short of space', async () => {
    drive.state.usage = { used: 900, quota: 1000 }
    const queue = createUploadQueue({ records: memoryRecords() })
    const asked = prompts()
    queue.setPrompts(asked)

    await queue.uploadFiles(
      [{ file: file('big.bin', 150) }, { file: file('small.bin', 60) }],
      target,
    )
    await settled(queue)

    expect(asked.asked).toEqual(['quota:1/2'])
    expect(drive.titlesIn('folder')).toEqual(['small.bin'])
  })

  it('stops the queue on a full Drive and starts it again with Retry all', async () => {
    drive.state.createLimit = 50
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('one.bin', 80) }, { file: file('two.bin', 10) }], target)
    await until(() => queue.state.halted !== null, 'the halt')

    expect(queue.state.halted).toBe('This Drive is full.')
    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['held', 'queued'])
    expect(queue.indicator.value).toMatchObject({ tone: 'paused' })

    drive.state.createLimit = Infinity
    queue.retryAll()
    await settled(queue)

    expect(queue.state.halted).toBeNull()
    expect(drive.titlesIn('folder')).toEqual(['one.bin', 'two.bin'])
  })

  it('fails only the file the site refuses as too large, and the others upload', async () => {
    drive.state.fileLimit = 50
    const queue = createUploadQueue({
      records: memoryRecords(),
      parallel: 1,
      maxFileSize: () => null,
    })
    queue.setPrompts(prompts())
    const tones: Array<string | undefined> = []
    drive.state.before = () => void tones.push(queue.indicator.value?.tone)

    await queue.uploadFiles(
      [{ file: file('film.mov', 80) }, { file: file('a.txt', 10) }, { file: file('b.txt', 20) }],
      target,
    )
    await settled(queue)

    const [film, ...rest] = queue.entries.value
    expect(film).toMatchObject({
      state: 'failed',
      error: 'Files can be up to 50 B. This one is 80 B.',
      retryable: false,
    })
    expect(rest.map((entry) => entry.state)).toEqual(['done', 'done'])
    expect(drive.titlesIn('folder')).toEqual(['a.txt', 'b.txt'])
    expect(queue.state.halted).toBeNull()
    expect(tones).not.toContain('paused')
  })

  it("refuses a file above the boot limit before any request, in the server's words", async () => {
    const queue = createUploadQueue({ records: memoryRecords(), maxFileSize: () => 1024 })
    queue.setPrompts(prompts())

    await queue.uploadFiles(
      [{ file: file('over.bin', 1025) }, { file: file('fits.bin', 1024) }],
      target,
    )
    await settled(queue)

    expect(queue.entries.value.map((entry) => [entry.state, entry.error])).toEqual([
      ['failed', 'Files can be up to 1 KB. This one is 1.1 KB.'],
      ['done', null],
    ])
    expect(drive.state.creates).toBe(1)
    expect(queue.state.halted).toBeNull()
  })

  it('resumes after a reload from the bytes the server holds, and proves the file with its sha256', async () => {
    const records = memoryRecords()
    const picked = file('draft.bin', 16 * drive.MiB + 100, 4242)
    drive.state.sessions.set('u-old', {
      parent: 'folder',
      filename: 'draft.bin',
      size: picked.size,
      received: 16 * drive.MiB,
    })
    await records.save(stored('u-old', picked.size, { bytesSent: 16 * drive.MiB }))

    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts({ pickFile: async () => picked }))
    await queue.restore()

    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['interrupted'])
    expect(queue.indicator.value?.attention).toBe(true)

    await queue.resume(queue.entries.value[0]!.id)
    await settled(queue)

    const expected = createHash('sha256')
      .update(new Uint8Array(await picked.arrayBuffer()))
      .digest('hex')
    expect(drive.state.chunkOffsets).toEqual([16 * drive.MiB])
    expect(drive.state.finished).toEqual([
      expect.objectContaining({ session: 'u-old', checksum: expected }),
    ])
    expect(records.all.size).toBe(0)
  })

  it('starts a new upload when the picked file is not the interrupted one', async () => {
    const records = memoryRecords()
    await records.save(stored('u-old', 10, { lastModified: 1, bytesSent: 4 }))
    drive.state.sessions.set('u-old', {
      parent: 'folder',
      filename: 'draft.bin',
      size: 10,
      received: 4,
    })
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts({ pickFile: async () => file('draft.bin', 10, 99) }))
    await queue.restore()

    await queue.resume(queue.entries.value[0]!.id)
    await settled(queue)

    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['interrupted', 'done'])
    expect(drive.state.sessions.get('u-old')?.received).toBe(4)
    expect(drive.state.finished).toEqual([
      expect.not.objectContaining({ checksum: expect.anything() }),
    ])
  })

  it('asks the server where to go on: a record ahead of the server does not send a stale offset', async () => {
    const records = memoryRecords()
    const picked = file('draft.bin', 16 * drive.MiB + 100, 4242)
    drive.state.sessions.set('u-old', {
      parent: 'folder',
      filename: 'draft.bin',
      size: picked.size,
      received: 0,
    })
    await records.save(stored('u-old', picked.size, { bytesSent: 16 * drive.MiB }))
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts({ pickFile: async () => picked }))
    await queue.restore()

    await queue.resume(queue.entries.value[0]!.id)
    await settled(queue)

    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['done'])
    expect(drive.state.chunkOffsets).toEqual([0, 2, 6, 14].map((mib) => mib * drive.MiB))
  })

  it('shows the restart note while uploading again after the server lost the session', async () => {
    const records = memoryRecords()
    const picked = file('draft.bin', 50, 4242)
    await records.save(stored('u-gone', picked.size, { bytesSent: 20 }))
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts({ pickFile: async () => picked }))
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    drive.state.before = (method, path) =>
      method === 'POST' && path === 'uploads' ? gate : undefined
    await queue.restore()

    const resumed = queue.resume(queue.entries.value[0]!.id)
    try {
      await until(() => queue.entries.value[0]!.note !== null, 'the note')
      expect(queue.entries.value[0]!.note).toBe(
        'The earlier upload expired. This file starts again.',
      )
    } finally {
      release()
    }
    await resumed
    await settled(queue)

    const [entry] = queue.entries.value
    expect(entry).toMatchObject({ state: 'done', note: null })
    expect(drive.state.creates).toBe(1)
    expect(drive.state.chunkOffsets).toEqual([0])
    expect(drive.state.finished).toEqual([
      expect.not.objectContaining({ checksum: expect.anything() }),
    ])
    expect(records.all.has('u-gone')).toBe(false)
    expect(records.all.size).toBe(0)
  })

  it('a row Retry after a 413 starts the queue again', async () => {
    drive.state.createLimit = 50
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())
    await queue.uploadFiles([{ file: file('one.bin', 80) }], target)
    await until(() => queue.state.halted !== null, 'the halt')

    drive.state.createLimit = Infinity
    queue.retry(queue.entries.value[0]!.id)
    await settled(queue)

    expect(queue.state.halted).toBeNull()
    expect(drive.titlesIn('folder')).toEqual(['one.bin'])
  })

  it('raises the red dot for a failure only while the tracker is closed', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    queue.setPrompts(prompts())
    queue.setTrackerMounted(true)
    queue.openTracker()
    await queue.uploadFiles([{ file: new File([], '') }], target)
    await settled(queue)
    expect(queue.entries.value[0]!.state).toBe('failed')
    expect(queue.indicator.value?.attention ?? false).toBe(false)

    queue.closeTracker()
    queue.retry(queue.entries.value[0]!.id)
    await settled(queue)
    expect(queue.entries.value[0]!.state).toBe('failed')
    expect(queue.indicator.value?.attention).toBe(true)
  })

  it('sends a direct upload to the storage target in one form, with progress, then finishes', async () => {
    drive.state.direct = true
    const records = memoryRecords()
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts())
    const seen: number[] = []

    await queue.uploadFiles([{ file: file('photo.jpg', 40) }], target)
    const stop = setInterval(() => seen.push(queue.entries.value[0]!.sent), 0)
    await settled(queue)
    clearInterval(stop)

    expect(drive.state.posts).toEqual([
      { url: 'https://bucket.test/', fields: ['key', 'policy', 'file'], size: 40 },
    ])
    expect(drive.state.chunkOffsets).toEqual([])
    expect(drive.state.finished).toEqual([
      expect.objectContaining({ parent_node: 'folder', title: 'photo.jpg' }),
    ])
    expect(drive.titlesIn('folder')).toEqual(['photo.jpg'])
    expect(queue.entries.value[0]!.state).toBe('done')
    expect(records.all.size).toBe(0)
  })

  it('finishes a direct upload again under a free title without sending the bytes twice', async () => {
    drive.state.direct = true
    const queue = createUploadQueue({ records: memoryRecords() })
    queue.setPrompts(prompts())
    drive.state.before = (_method, path) => {
      if (path.endsWith('/finish') && !drive.titlesIn('folder').includes('late.txt')) {
        drive.add({ title: 'late.txt', kind: 'file', parent: 'folder', size: 1 })
      }
    }
    await queue.uploadFiles([{ file: file('late.txt', 9) }], target)
    await settled(queue)

    expect(drive.state.posts).toHaveLength(1)
    expect(drive.titlesIn('folder')).toEqual(['late (1).txt', 'late.txt'])
  })

  it('starts an interrupted direct upload again, and says so', async () => {
    drive.state.direct = true
    const records = memoryRecords()
    await records.save(stored('u-direct', 12, { mode: 'direct', bytesSent: 6 }))
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts({ pickFile: async () => file('draft.bin', 12, 4242) }))
    await queue.restore()

    expect(queue.entries.value[0]).toMatchObject({
      state: 'interrupted',
      sent: 0,
      note: 'This upload cannot continue where it stopped. It starts again.',
    })
    await queue.resume(queue.entries.value[0]!.id)
    await settled(queue)

    expect(drive.state.creates).toBe(1)
    expect(drive.state.posts).toHaveLength(1)
    expect(queue.entries.value[0]!.state).toBe('done')
    expect(records.all.size).toBe(0)
  })

  it('creates a folder tree top-down, and keeps both when the top folder exists', async () => {
    drive.add({ title: 'photos', kind: 'folder', parent: 'folder', size: 0 })
    const queue = createUploadQueue({ records: memoryRecords() })
    const asked = prompts()
    queue.setPrompts(asked)

    await queue.uploadFolders(
      [
        {
          title: 'photos',
          folders: ['2024', '2024/june'],
          files: [
            { folder: '', file: file('cover.jpg', 3) },
            { folder: '2024/june', file: file('beach.jpg', 4) },
          ],
        },
      ],
      target,
    )
    await settled(queue)

    expect(asked.asked).toEqual(['folder:photos'])
    const top = [...drive.state.nodes.values()].find((node) => node.title === 'photos (1)')!
    expect(drive.titlesIn(top.name)).toEqual(['2024', 'cover.jpg'])
    const year = [...drive.state.nodes.values()].find((node) => node.title === '2024')!
    const june = [...drive.state.nodes.values()].find((node) => node.title === 'june')!
    expect(june.parent).toBe(year.name)
    expect(drive.titlesIn(june.name)).toEqual(['beach.jpg'])
  })
})

describe('Rate-limited folder imports', () => {
  const tree = {
    title: 'photos',
    folders: ['2024', '2024/june', 'misc'],
    files: [
      { folder: '', file: file('cover.jpg', 3) },
      { folder: '2024/june', file: file('beach.jpg', 4) },
      { folder: '2024/june', file: file('sunset.jpg', 5) },
      { folder: 'misc', file: file('notes.txt', 2) },
    ],
  }
  const folderNamed = (title: string) =>
    [...drive.state.nodes.values()].filter((node) => node.title === title)
  const folderTitle = (path: string, body: string) =>
    path === 'nodes' ? String(JSON.parse(body || '{}').title) : null
  const entryNamed = (queue: UploadQueue, title: string) =>
    queue.entries.value.find((entry) => entry.title === title)!
  const states = (queue: UploadQueue) => queue.entries.value.map((entry) => entry.state)
  const expectFullTree = () => {
    expect(folderNamed('photos')).toHaveLength(1)
    expect(folderNamed('2024')).toHaveLength(1)
    expect(folderNamed('june')).toHaveLength(1)
    expect(folderNamed('misc')).toHaveLength(1)
    expect(drive.titlesIn(folderNamed('photos')[0]!.name)).toEqual(['2024', 'cover.jpg', 'misc'])
    expect(drive.titlesIn(folderNamed('2024')[0]!.name)).toEqual(['june'])
    expect(drive.titlesIn(folderNamed('june')[0]!.name)).toEqual(['beach.jpg', 'sunset.jpg'])
    expect(drive.titlesIn(folderNamed('misc')[0]!.name)).toEqual(['notes.txt'])
  }

  async function importWhileLimited(limitedTitle: string, options: { parallel?: number } = {}) {
    const server = {
      clock: 0,
      jump: RETRY_FOR_MS,
      wait: 0,
      limited: true,
      attempts: new Array<string>(),
    }
    drive.state.drop = (method, path, body) => {
      const title = folderTitle(path, body)
      if (method !== 'POST' || !title) return null
      server.attempts.push(title)
      if (title !== limitedTitle || !server.limited) return null
      server.clock += server.jump
      return 429
    }
    const queue = createUploadQueue({
      records: memoryRecords(),
      now: () => server.clock,
      backoff: () => server.wait,
      ...options,
    })
    queue.setPrompts(prompts())
    await queue.uploadFolders([tree], target)
    await settled(queue)
    return { queue, server }
  }

  it('waits out a 429 on folder creation, with and without Retry-After, before uploading into it', async () => {
    const order: string[] = []
    const limited = new Map([
      ['photos', 1],
      ['june', 1],
    ])
    drive.state.drop = (method, path, body) => {
      const title = folderTitle(path, body)
      if (method === 'POST' && path === 'uploads') order.push('upload')
      if (method !== 'POST' || !title) return null
      order.push(`folder:${title}`)
      const left = limited.get(title) ?? 0
      if (!left) return null
      limited.set(title, left - 1)
      return title === 'photos'
        ? new Response('Slow down', { status: 429, headers: { 'Retry-After': '0' } })
        : 429
    }
    const queue = createUploadQueue({ records: memoryRecords(), backoff: () => 0 })
    queue.setPrompts(prompts())

    await queue.uploadFolders([tree], target)
    await settled(queue)

    expect(order.filter((step) => step === 'folder:photos')).toHaveLength(2)
    expect(order.filter((step) => step === 'folder:june')).toHaveLength(2)
    expect(order.indexOf('upload')).toBeGreaterThan(order.lastIndexOf('folder:misc'))
    expect(states(queue)).toEqual(['done', 'done', 'done', 'done'])
    expectFullTree()
  })

  it('keeps files Retry-able while folder creation stays rate limited, and Retry all creates each missing folder once', async () => {
    const { queue, server } = await importWhileLimited('2024')

    expect(entryNamed(queue, 'cover.jpg').state).toBe('done')
    for (const title of ['beach.jpg', 'sunset.jpg', 'notes.txt'])
      expect(entryNamed(queue, title)).toMatchObject({ state: 'failed', retryable: true })
    expect(folderNamed('2024')).toEqual([])

    server.limited = false
    server.attempts = []
    let held = 0
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    drive.state.before = (method, path) => {
      if (method !== 'POST' || path !== 'nodes') return
      held += 1
      return gate
    }
    queue.retryAll()
    await until(() => held > 0, 'the retried folders to be requested')
    await new Promise((resolve) => setTimeout(resolve, 20))
    release()
    await settled(queue)

    expect(server.attempts.sort()).toEqual(['2024', 'june', 'misc'])
    expect(states(queue)).toEqual(['done', 'done', 'done', 'done'])
    expectFullTree()
  })

  it('stops creating a folder, and frees its upload slot, once every upload waiting for it is cancelled', async () => {
    const { queue, server } = await importWhileLimited('june', { parallel: 1 })
    server.jump = 0
    server.wait = 100
    server.attempts = []

    queue.retryAll()
    await until(() => server.attempts.includes('june'), 'the retried folder to be rate limited')
    queue.cancelAll()
    server.limited = false
    await queue.uploadFiles([{ file: file('late.txt', 3) }], target)
    await until(() => entryNamed(queue, 'late.txt').state === 'done', 'the next upload to finish')

    expect(server.attempts).toEqual(['june'])
    expect(folderNamed('june')).toEqual([])
    expect(states(queue)).toEqual(['done', 'cancelled', 'cancelled', 'cancelled', 'done'])
  })

  it('keeps creating a folder for the uploads still waiting when one of them is cancelled', async () => {
    const { queue, server } = await importWhileLimited('june')
    server.jump = 0
    server.wait = 50
    server.attempts = []

    queue.retryAll()
    await until(() => server.attempts.includes('june'), 'the retried folder to be rate limited')
    queue.cancel(entryNamed(queue, 'beach.jpg').id)
    server.limited = false
    await settled(queue)

    expect(states(queue)).toEqual(['done', 'cancelled', 'done', 'done'])
    expect(folderNamed('june')).toHaveLength(1)
    expect(drive.titlesIn(folderNamed('june')[0]!.name)).toEqual(['sunset.jpg'])
  })

  it('uses the top folder whose creation reply was lost, without asking about a collision', async () => {
    let lost = false
    drive.state.lose = (method, path, body) => {
      if (lost || method !== 'POST' || folderTitle(path, body) !== 'photos') return false
      return (lost = true)
    }
    const asked = prompts()
    const queue = createUploadQueue({ records: memoryRecords(), backoff: () => 0 })
    queue.setPrompts(asked)

    await queue.uploadFolders([tree], target)
    await settled(queue)

    expect(lost).toBe(true)
    expect(asked.asked).toEqual([])
    expect(states(queue)).toEqual(['done', 'done', 'done', 'done'])
    expect(drive.titlesIn('folder')).toEqual(['photos'])
    expectFullTree()
  })

  it('keeps files Retry-able when finding a folder whose creation reply was lost fails for a while', async () => {
    let lost = false
    let listing = false
    drive.state.lose = (method, path, body) => {
      if (lost || method !== 'POST' || folderTitle(path, body) !== '2024') return false
      return (lost = true)
    }
    drive.state.drop = (method, path) =>
      method === 'GET' && path.endsWith('/children') && !listing
        ? new Response('Unavailable', { status: 503, headers: { 'Retry-After': '0' } })
        : null
    const queue = createUploadQueue({ records: memoryRecords(), backoff: () => 0 })
    queue.setPrompts(prompts())

    await queue.uploadFolders([tree], target)
    await settled(queue)

    expect(lost).toBe(true)
    expect(entryNamed(queue, 'beach.jpg')).toMatchObject({ state: 'failed', retryable: true })

    listing = true
    queue.retryAll()
    await settled(queue)

    expect(states(queue)).toEqual(['done', 'done', 'done', 'done'])
    expectFullTree()
  })

  it('fails the files of a folder the server refuses, with no Retry, while the rest upload', async () => {
    drive.state.drop = (method, path, body) =>
      method === 'POST' && folderTitle(path, body) === '2024'
        ? new Response(JSON.stringify({ errors: [{ type: 'PermissionError', message: 'No' }] }), {
            status: 403,
          })
        : null
    const queue = createUploadQueue({ records: memoryRecords(), backoff: () => 0 })
    queue.setPrompts(prompts())

    await queue.uploadFolders([tree], target)
    await settled(queue)

    expect(states(queue)).toEqual(['done', 'failed', 'failed', 'done'])
    expect(entryNamed(queue, 'beach.jpg').retryable).toBe(false)
    expect(entryNamed(queue, 'sunset.jpg').retryable).toBe(false)
  })
})

describe('Cancel and reconnect', () => {
  const PUT = (method: string) => method === 'PUT'

  it('cancel stops an upload and forgets its record, and Retry goes on from the bytes the server holds', async () => {
    const records = memoryRecords()
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts())
    let release: (() => void) | null = null
    let chunks = 0
    drive.state.before = (method) => {
      if (PUT(method) && ++chunks === 2) return new Promise((resolve) => (release = resolve))
    }
    await queue.uploadFiles([{ file: file('movie.mp4', 6 * drive.MiB) }], target)
    await until(() => release !== null, 'the second chunk')
    const entry = queue.entries.value[0]!
    expect(records.all.size).toBe(1)

    queue.cancel(entry.id)
    release!()
    expect(entry.state).toBe('cancelled')
    await until(() => records.all.size === 0, 'the record to go')

    queue.retry(entry.id)
    await settled(queue)
    expect(entry.state).toBe('done')
    expect(drive.state.creates).toBe(1)
    expect(drive.state.chunkOffsets).toEqual([0, 2 * drive.MiB])
    expect(drive.titlesIn('folder')).toEqual(['movie.mp4'])
  })

  it('skips the title question of an upload cancelled while it waits its turn', async () => {
    drive.add({ title: 'a.txt', kind: 'file', parent: 'folder', size: 1 })
    drive.add({ title: 'b.txt', kind: 'file', parent: 'folder', size: 1 })
    const queue = createUploadQueue({ records: memoryRecords() })
    let answer: (() => void) | null = null
    const asked = prompts({
      collision: async (input) => {
        asked.asked.push(input.title)
        await new Promise<void>((resolve) => (answer = resolve))
        return { action: 'keep-both', applyToAll: false }
      },
    })
    queue.setPrompts(asked)
    await queue.uploadFiles([{ file: file('a.txt', 3) }, { file: file('b.txt', 3) }], target)
    await until(() => answer !== null, 'the first question')
    await new Promise((resolve) => setTimeout(resolve, 30))

    queue.cancel(queue.entries.value[1]!.id)
    answer!()
    await settled(queue)

    expect(asked.asked).toEqual(['a.txt'])
    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['done', 'cancelled'])
    expect(drive.titlesIn('folder')).toEqual(['a (1).txt', 'a.txt', 'b.txt'])
  })

  it('cancelling the held upload lets the files behind it go, with no Retry all', async () => {
    drive.state.createLimit = 50
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())

    await queue.uploadFiles(
      [{ file: file('big.bin', 80) }, { file: file('small.bin', 10) }],
      target,
    )
    await until(() => queue.state.halted !== null, 'the halt')
    queue.cancel(queue.entries.value[0]!.id)

    expect(queue.state.halted).toBeNull()
    await settled(queue)
    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['cancelled', 'done'])
    expect(drive.titlesIn('folder')).toEqual(['small.bin'])
  })

  it('leaves the queue halted while another upload is still held', async () => {
    drive.state.createLimit = 50
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 2 })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('one.bin', 80) }, { file: file('two.bin', 90) }], target)
    await until(
      () => queue.entries.value.every((entry) => entry.state === 'held'),
      'both uploads to be held',
    )
    queue.cancel(queue.entries.value[0]!.id)

    expect(queue.state.halted).toBe('This Drive is full.')
    queue.cancelAll()
    expect(queue.state.halted).toBeNull()
  })

  it('leaves a cancelled file out of the run’s bytes', async () => {
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())
    let release: (() => void) | null = null
    drive.state.before = (method) => {
      if (PUT(method) && !release) return new Promise((resolve) => (release = resolve))
    }

    await queue.uploadFiles(
      [{ file: file('keep.bin', 100) }, { file: file('stop.bin', 300) }],
      target,
    )
    await until(() => release !== null, 'the first chunk')
    expect(queue.indicator.value?.bytes?.total).toBe(400)

    queue.cancel(queue.entries.value[1]!.id)

    expect(queue.indicator.value?.bytes?.total).toBe(100)
    release!()
    await settled(queue)
  })

  it('a direct upload that moved bytes gets a fresh retry window', async () => {
    drive.state.direct = true
    let clock = 0
    let posts = 0
    drive.state.bucketDrop = () => {
      posts += 1
      if (posts === 1) return 0
      if (posts > 2) return null
      clock += RETRY_FOR_MS + 1
      return 20
    }
    const queue = createUploadQueue({
      records: memoryRecords(),
      now: () => clock,
      backoff: () => 0,
    })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('film.mov', 40) }], target)
    await settled(queue)

    expect(queue.entries.value[0]!.state).toBe('done')
  })

  it('offline, waits for the network without a limit while other files keep waiting', async () => {
    let offline = false
    let dropped = false
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => !offline)
    drive.state.before = (method) => {
      if (PUT(method) && !dropped) offline = dropped = true
    }
    drive.state.drop = (method) => (PUT(method) && offline ? 'network' : null)
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('one.bin', 10) }, { file: file('two.bin', 10) }], target)
    await until(() => queue.entries.value[0]!.state === 'reconnecting', 'the reconnect')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(queue.entries.value.map((entry) => [entry.state, entry.offline])).toEqual([
      ['reconnecting', true],
      ['queued', false],
    ])
    expect(queue.indicator.value).toMatchObject({ tone: 'paused' })

    offline = false
    window.dispatchEvent(new Event('online'))
    await settled(queue)
    expect(queue.entries.value.map((entry) => entry.state)).toEqual(['done', 'done'])
    expect(drive.titlesIn('folder')).toEqual(['one.bin', 'two.bin'])
  })

  it('ends as done when a finish arrived but its reply was lost', async () => {
    let lost = false
    drive.state.lose = (method, path) => {
      if (method !== 'POST' || !path.endsWith('/finish') || lost) return false
      return (lost = true)
    }
    const queue = createUploadQueue({ records: memoryRecords(), backoff: () => 0 })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('report.pdf', 10) }], target)
    await settled(queue)

    expect(queue.entries.value[0]).toMatchObject({ state: 'done', node: expect.any(String) })
    expect(drive.state.finished).toHaveLength(1)
    expect(drive.titlesIn('folder')).toEqual(['report.pdf'])
  })

  it('gives up after five minutes of busy replies, and Retry finishes the file', async () => {
    let clock = 0
    let tries = 0
    drive.state.drop = (method) => {
      if (!PUT(method)) return null
      tries += 1
      clock += 30_000
      return 503
    }
    const queue = createUploadQueue({
      records: memoryRecords(),
      now: () => clock,
      backoff: () => 0,
    })
    queue.setPrompts(prompts())

    await queue.uploadFiles([{ file: file('one.bin', 10) }], target)
    await settled(queue)
    expect(queue.entries.value[0]).toMatchObject({ state: 'failed', retryable: true })
    expect(tries).toBeGreaterThan(5)

    drive.state.drop = null
    queue.retry(queue.entries.value[0]!.id)
    await settled(queue)
    expect(queue.entries.value[0]!.state).toBe('done')
  })
})

describe('Leaving and coming back', () => {
  const leave = () => {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }
  const session = (size: number) => ({ parent: 'folder', filename: 'x', size, received: 0 })

  it('asks before the page closes while files wait or upload, and not after they finish', async () => {
    const queue = createUploadQueue({ records: memoryRecords(), parallel: 1 })
    queue.setPrompts(prompts())
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    drive.state.before = (method) => (method === 'PUT' ? gate : undefined)
    expect(leave()).toBe(false)

    await queue.uploadFiles([{ file: file('one.bin', 4) }, { file: file('two.bin', 4) }], target)
    expect(leave()).toBe(true)

    release()
    await settled(queue)
    expect(leave()).toBe(false)
  })

  it('opens the tracker when a reload left stopped uploads', async () => {
    const records = memoryRecords()
    await records.save(stored('u-old', 10))
    const queue = createUploadQueue({ records })
    await queue.restore()
    expect(queue.state.trackerOpen).toBe(true)
  })

  it('raises the red dot for a failure while the open tracker is not on screen', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    queue.setPrompts(prompts())
    queue.openTracker()
    queue.setTrackerMounted(false)

    await queue.uploadFiles([{ file: new File([], '') }], target)
    await settled(queue)

    expect(queue.entries.value[0]!.state).toBe('failed')
    expect(queue.indicator.value?.attention).toBe(true)
  })

  it('Resume all starts readable handles at once and matches picked files to the rest', async () => {
    const records = memoryRecords()
    const handled = file('photo.jpg', 6, 11)
    const handle: FileSystemFileHandle = fromAny({
      queryPermission: async () => 'granted',
      getFile: async () => handled,
    })
    drive.state.sessions.set('u-a', session(6))
    drive.state.sessions.set('u-b', session(8))
    await records.save(stored('u-a', 6, { name: 'photo.jpg', lastModified: 11, handle }))
    await records.save(stored('u-b', 8, { name: 'notes.txt', lastModified: 22 }))
    const queue = createUploadQueue({ records })
    queue.setPrompts(prompts())
    await queue.restore()
    const pickFiles = vi.fn(async () => [file('notes.txt', 8, 22), file('other.txt', 3, 1)])

    await queue.resumeAll(pickFiles)
    await settled(queue)

    expect(pickFiles).toHaveBeenCalledOnce()
    expect(queue.entries.value.map((entry) => [entry.title, entry.state])).toEqual([
      ['photo.jpg', 'done'],
      ['notes.txt', 'done'],
    ])
    expect(drive.titlesIn('folder')).toEqual(['notes.txt', 'photo.jpg'])
  })
})

describe('Reading a dropped folder', () => {
  it('shows the files found while a slow walk runs, then hands the tree over', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    let finish!: () => void
    const walked = new Promise<void>((resolve) => (finish = resolve))
    const reading = queue.readFolders(
      {
        folders: ['photos'],
        read: async (onFound) => {
          onFound?.()
          onFound?.()
          await walked
          return { files: [], folders: [{ title: 'photos', folders: [], files: [] }] }
        },
      },
      target,
    )

    await until(() => queue.state.reading !== null, 'the reading state')
    expect(queue.state.reading?.found).toBe(2)
    expect(queue.state.trackerOpen).toBe(true)
    finish()
    expect((await reading)?.folders.map((folder) => folder.title)).toEqual(['photos'])
    expect(queue.state.reading).toBeNull()
  })

  it('a walk the browser refuses adds a failed row with no Retry', async () => {
    const queue = createUploadQueue({ records: memoryRecords() })
    const selection = await queue.readFolders(
      {
        folders: ['photos', 'music'],
        read: async () => {
          throw new FolderReadError('music')
        },
      },
      target,
    )

    expect(selection).toBeNull()
    expect(queue.entries.value.map((entry) => [entry.title, entry.state, entry.error])).toEqual([
      ['music', 'failed', 'Could not read “music”.'],
    ])
    expect(queue.entries.value[0]!.retryable).toBe(false)
    expect(queue.state.trackerOpen).toBe(true)
  })
})

describe('Upload records', () => {
  const record = (upload_id: string, at: number, parent = 'folder') => ({
    upload_id,
    mode: 'chunked' as const,
    parent,
    name: 'a.bin',
    size: 1,
    lastModified: 1,
    bytesSent: 0,
    createdAt: at,
    touchedAt: at,
  })

  beforeEach(() => createUploadRecords({ owner: () => ME }).clear())

  it('keeps a record for 24 hours after its last write, then drops it', async () => {
    let now = 1_000_000
    const records = createUploadRecords({ now: () => now, owner: () => ME })
    await records.save(record('u1', now))

    now += RECORD_LIFETIME_MS - 1
    await records.save({ ...record('u1', 1_000_000), touchedAt: now })
    now += RECORD_LIFETIME_MS - 1
    expect((await records.load()).map((found) => found.upload_id)).toEqual(['u1'])
    now += 1
    expect(await records.load()).toEqual([])
  })

  it("never shows one user's records to another, and deletes them", async () => {
    let owner: UploadOwner = { user: 'alice@example.com', link: null }
    const records = createUploadRecords({ owner: () => owner })
    await records.save(record('alice-upload', Date.now()))

    owner = { user: 'bob@example.com', link: null }
    expect(await records.load()).toEqual([])
    owner = { user: 'alice@example.com', link: null }
    expect(await records.load()).toEqual([])
  })

  it("shows a guest's record only through the link that reached its folder", async () => {
    let owner: UploadOwner = { user: 'Guest', link: 'LINKA' }
    const records = createUploadRecords({ owner: () => owner })
    await records.save(record('guest-upload', Date.now()))

    owner = { user: 'Guest', link: 'LINKB' }
    expect(await records.load()).toEqual([])
    owner = { user: 'Guest', link: 'LINKA' }
    expect((await records.load()).map((found) => found.upload_id)).toEqual(['guest-upload'])
  })

  it('sign out forgets every entry and record of the queue', async () => {
    const records = createUploadRecords({ owner: () => ME })
    await records.save(record('mine', Date.now()))
    const queue = createUploadQueue({ records })
    await queue.restore()
    expect(queue.entries.value).toHaveLength(1)

    await queue.forget()

    expect(queue.entries.value).toEqual([])
    expect(await records.load()).toEqual([])
  })
})

describe('Upload targets', () => {
  const folder = (kind: string, role: number, state = 'Active') => ({
    name: 'f1',
    root: 'r1',
    kind,
    state,
    access: { role },
  })

  it('takes uploads only into an Active folder or root where the caller has UPLOAD', () => {
    expect(uploadTargetOf(folder('folder', 30))).toEqual({ parent: 'f1', root: 'r1' })
    expect(uploadTargetOf(folder('root', 50))).toEqual({ parent: 'f1', root: 'r1' })
    expect(uploadTargetOf(folder('folder', 20))).toBeNull()
    expect(uploadTargetOf(folder('file', 50))).toBeNull()
    expect(uploadTargetOf(undefined)).toBeNull()
    expect(uploadTargetOf(folder('folder', 50, 'Trashed'))).toBeNull()
  })
})
