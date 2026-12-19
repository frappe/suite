import { fakeServer, join } from '@suite/collab-client/test-support'
import type { JSONContent } from '@tiptap/core'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { applyUpdate, Doc } from 'yjs'

import { HOLD_UP_MS } from '@/apps/writer/collab/timeout'
import { uploadMedia } from '@/apps/writer/drive'

import { rooms } from './writer-surface-fakes'
import {
  buttonLabelled,
  mountedSurface,
  navigateTo,
  oneVersion,
  resetSurface,
  versionRow,
  type EditorElement,
  type Versions,
} from './writer-surface-fixtures'

vi.hoisted(() => {
  vi.stubGlobal('__SUITE_BUILD__', '100')
  vi.stubEnv('DEV', false)
})

vi.mock('frappe-ui', async () => (await import('./writer-surface-fakes')).fakeFrappeUi())
vi.mock('@/apps/drive', async (importOriginal) => {
  const { fakeDrive } = await import('./writer-surface-fakes')
  return fakeDrive(await importOriginal<typeof import('@/apps/drive')>())
})
vi.mock('@/platform/collab', async () =>
  (await import('./writer-surface-fakes')).fakeCollabPlatform(),
)
vi.mock('./writerDocument', async (importOriginal) => {
  const { fakeWriterDocument } = await import('./writer-surface-fakes')
  return fakeWriterDocument(await importOriginal<typeof import('./writerDocument')>())
})
vi.mock('./WriterDocumentMenu.vue', async () =>
  (await import('./writer-surface-fakes')).fakeDocumentMenu(),
)
vi.mock('@/apps/writer/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/writer/drive')>()),
  uploadMedia: vi.fn(),
}))
vi.mock('@/apps/writer/components/core-editor/WriterToolbar.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/writer/components/core-editor/WriterBubbleMenu.vue', () => ({
  default: { render: () => null },
}))

class DecodedImage {
  onload: (() => void) | null = null
  set src(_: string) {
    setTimeout(() => this.onload?.())
  }

  removeAttribute() {}
}

class NodeBlobReader {
  result: string | null = null
  onloadend: (() => void) | null = null
  async readAsDataURL(blob: Blob) {
    const base64 = Buffer.from(await blob.arrayBuffer()).toString('base64')
    this.result = `data:${blob.type};base64,${base64}`
    this.onloadend?.()
  }
}

beforeEach(() => {
  vi.stubGlobal('Image', DecodedImage)
  vi.stubGlobal('FileReader', NodeBlobReader)
})
afterEach(() => {
  vi.useRealTimers()
  resetSurface()
})

const PICTURE_URL = '/files/chart.png'

function savedPictures(server: ReturnType<typeof fakeServer>) {
  const doc = new Doc()
  for (const row of server.rows) {
    applyUpdate(doc, row.bytes)
  }

  return imagesIn(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment('default'))).map(
    (image) => image.attrs?.src ?? null,
  )
}

function imagesIn(node: JSONContent): JSONContent[] {
  if (node.type === 'image') {
    return [node]
  }

  return (node.content ?? []).flatMap(imagesIn)
}

async function opened(versions = oneVersion) {
  const finishes: ((isDone: boolean) => void)[] = []
  vi.mocked(uploadMedia).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        finishes.push((isDone) => {
          if (isDone) {
            resolve({ file_url: PICTURE_URL })
          } else {
            reject(new Error())
          }
        })
      }),
  )
  const server = fakeServer()
  const endpoints = server.endpoints()
  const room = await join(endpoints)
  const { push } = endpoints
  endpoints.push = async (...args) => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return push(...args)
  }

  rooms.next = room
  const root = await mountedSurface(versions)
  await vi.waitFor(() => expect(root.querySelector('.ProseMirror')).not.toBeNull())
  const { editor } = root.querySelector<EditorElement>('.ProseMirror')!
  async function upload() {
    const count = finishes.length + 1
    editor.commands.uploadImage(
      new File([new Uint8Array([137, 80, 78, 71])], 'chart.png', { type: 'image/png' }),
    )
    await vi.waitFor(() =>
      expect([
        finishes.length,
        room.status.saveState,
        savedPictures(server).includes(null),
      ]).toEqual([count, 'clean', true]),
    )
    return finishes[count - 1]
  }

  return { server, endpoints, root, editor, upload }
}

const versionWithContent = fromPartial<Versions>({
  ...oneVersion,
  contentUrl: () => '/version/3',
})

async function restoreOldVersion(root: Element) {
  versionRow(root, 'Before review').click()
  await vi.waitFor(() => expect(buttonLabelled(root, 'Restore this version')).toBeTruthy())
  buttonLabelled(root, 'Restore this version')!.click()
}

async function nameVersion(root: Element) {
  root.querySelector<HTMLElement>('[data-save-version]')!.click()
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Version name"]')).not.toBeNull())
  const name = root.querySelector<HTMLInputElement>('[aria-label="Version name"]')!
  name.value = 'With chart'
  name.dispatchEvent(new Event('input'))
  name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
}

function headerState(root: Element) {
  return root.querySelector('[data-save-state]')!.textContent
}

it('holds saving, Ctrl-S, versions and restores until a picture is uploaded', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<p>back then</p>')),
  )
  const taken: unknown[] = []
  const create = vi.fn(async () => taken.push(savedPictures(server)))
  const { server, endpoints, root, upload } = await opened(
    fromPartial<Versions>({ ...versionWithContent, create }),
  )
  const finish = await upload()
  expect(headerState(root)).toBe('saving')

  const toasts: unknown[] = []
  vi.spyOn(toast, 'success').mockImplementation((message) =>
    toasts.push([message, savedPictures(server)]),
  )
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, metaKey: true }))
  await nameVersion(root)
  finish(true)
  await vi.waitFor(() => expect(create).toHaveBeenCalled())
  await vi.waitFor(() => expect(headerState(root)).toBe('clean'))
  expect(taken).toEqual([[PICTURE_URL]])
  expect(toasts).toContainEqual(['Saved document', [PICTURE_URL]])

  const beforeRestore: unknown[] = []
  const { beginRestore } = endpoints
  endpoints.beginRestore = async (...args) => {
    beforeRestore.push(savedPictures(server))
    return beginRestore(...args)
  }

  const finishSecond = await upload()
  await restoreOldVersion(root)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve))
  finishSecond(true)
  await vi.waitFor(() => expect(beforeRestore).toEqual([[PICTURE_URL, PICTURE_URL]]))
})

it('goes back to Saved when an upload fails', async () => {
  const { root, upload } = await opened()
  const finish = await upload()
  finish(false)

  await vi.waitFor(() => expect(headerState(root)).toBe('clean'))
})

it('asks before leaving an upload that outlasts the wait', async () => {
  const { root, upload } = await opened()
  await upload()
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  vi.useFakeTimers()
  const leaving = navigateTo('/away')
  await vi.advanceTimersByTimeAsync(HOLD_UP_MS - 1)
  expect(confirm).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await leaving
  expect(confirm.mock.calls).toEqual([
    ['A file is still uploading and will be lost. Leave this document?'],
  ])
  expect(root.querySelector('.ProseMirror')).not.toBeNull()
})

it('refuses to restore when an upload outlasts the wait', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<p>back then</p>')),
  )
  const { server, endpoints, root, upload } = await opened(versionWithContent)
  const finish = await upload()
  const beginRestore = vi.spyOn(endpoints, 'beginRestore')
  const refused = vi.spyOn(toast, 'error')
  root.querySelector<HTMLElement>('[data-open-versions]')!.click()
  await vi.waitFor(() => expect(versionRow(root, 'Before review')).toBeTruthy())
  vi.useFakeTimers()
  await restoreOldVersion(root)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  await vi.advanceTimersByTimeAsync(HOLD_UP_MS)
  expect(refused.mock.calls).toEqual([['Your changes are still saving. Try again in a moment.']])
  expect(beginRestore).not.toHaveBeenCalled()

  finish(true)
  await vi.waitFor(() => expect(savedPictures(server)).toEqual([PICTURE_URL]))
})

it('saves a version once the upload of a deleted picture ends', async () => {
  const create = vi.fn(async () => {})
  const { server, root, editor, upload } = await opened(
    fromPartial<Versions>({ ...oneVersion, create }),
  )
  const finish = await upload()
  editor.commands.clearContent()
  await vi.waitFor(() => expect(savedPictures(server)).toEqual([]))
  await nameVersion(root)
  await new Promise((resolve) => setTimeout(resolve))
  expect(create).not.toHaveBeenCalled()

  finish(true)
  await vi.waitFor(() => expect(create).toHaveBeenCalled())
})

it('refuses to restore when an upload starts on the way', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<p>back then</p>')),
  )
  const { server, endpoints, root, upload } = await opened(versionWithContent)
  const refused = vi.spyOn(toast, 'error')
  const { beginRestore } = endpoints
  let finish: ((isDone: boolean) => void) | undefined
  endpoints.beginRestore = async (...args) => {
    finish ??= await upload()
    return beginRestore(...args)
  }

  root.querySelector<HTMLElement>('[data-open-versions]')!.click()
  await vi.waitFor(() => expect(versionRow(root, 'Before review')).toBeTruthy())
  await restoreOldVersion(root)
  await vi.waitFor(() =>
    expect(refused.mock.calls).toEqual([['Your changes are still saving. Try again in a moment.']]),
  )
  finish!(true)
  await vi.waitFor(() => expect(savedPictures(server)).toEqual([PICTURE_URL]))
})
