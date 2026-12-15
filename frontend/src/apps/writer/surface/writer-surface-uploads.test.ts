import { fakeServer, join } from '@suite/collab-client/test-support'
import type { JSONContent } from '@tiptap/core'
import { yXmlFragmentToProsemirrorJSON } from '@tiptap/y-tiptap'
import { fromPartial } from '@total-typescript/shoehorn'
import { toast } from 'frappe-ui'
import type { UploadFunction } from 'frappe-ui/editor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyUpdate, Doc } from 'yjs'

import { uploadMedia } from '@/apps/writer/drive'

import { realEditors, rooms } from './writer-surface-fakes'
import {
  buttonLabelled,
  mountedSurface,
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
vi.mock('@/platform/session', async (importOriginal) => {
  const { fakeSession } = await import('./writer-surface-fakes')
  return fakeSession(await importOriginal<typeof import('@/platform/session')>())
})
vi.mock('@/platform/collab', async () =>
  (await import('./writer-surface-fakes')).fakeCollabPlatform(),
)
vi.mock('./writerDocument', async (importOriginal) => {
  const { fakeWriterDocument } = await import('./writer-surface-fakes')
  return fakeWriterDocument(await importOriginal<typeof import('./writerDocument')>())
})
vi.mock('@/apps/writer/components/CollabTextEditor.vue', async (importOriginal) => {
  const { fakeCollabTextEditor } = await import('./writer-surface-fakes')
  const real =
    await importOriginal<typeof import('@/apps/writer/components/CollabTextEditor.vue')>()
  return fakeCollabTextEditor(real)
})
vi.mock('@/platform/collab/UsersBar.vue', () => ({ default: { render: () => null } }))
vi.mock('./WriterDocumentMenu.vue', async () =>
  (await import('./writer-surface-fakes')).fakeDocumentMenu(),
)
vi.mock('@/platform/collab/names', async (importOriginal) => {
  const { fakeNames } = await import('./writer-surface-fakes')
  return fakeNames(await importOriginal<typeof import('@/platform/collab/names')>())
})
vi.mock('./VersionPreview.vue', async () =>
  (await import('./writer-surface-fakes')).fakeVersionPreview(),
)
vi.mock('@/apps/writer/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/writer/drive')>()),
  uploadMedia: vi.fn(),
}))
vi.mock('@/apps/writer/components/core-editor/WriterToolbar.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/writer/components/DocumentTabs.vue', () => ({ default: { render: () => null } }))
vi.mock('@/apps/writer/components/DocumentOutline.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/writer/components/ToCMobile.vue', () => ({ default: { render: () => null } }))
vi.mock('@/apps/writer/components/core-editor/WriterBubbleMenu.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/writer/components/core-editor/LinkPopover.vue', () => ({
  default: { render: () => null },
}))
vi.mock('@/apps/writer/components/core-editor/table/TableControls.vue', () => ({
  default: { render: () => null },
}))

class DecodedImage {
  naturalWidth = 40
  naturalHeight = 20
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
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
afterEach(resetSurface)

const PICTURE_URL = '/api/method/suite.writer.api.embed.get?id=embed-1'

function heldUploads() {
  const finishes: ((outcome: 'done' | 'failed') => void)[] = []
  vi.mocked(uploadMedia).mockImplementation(
    (_document, _file, options?: Parameters<UploadFunction>[1]) =>
      new Promise((resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('Upload cancelled')))
        finishes.push((outcome) => {
          if (outcome === 'done') {
            resolve({ file_url: PICTURE_URL })
          } else {
            reject(new Error('Failed'))
          }
        })
      }),
  )
  return finishes
}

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

async function openedOnServer(versions: Versions = oneVersion) {
  const server = fakeServer()
  const endpoints = server.endpoints()
  const room = await join(endpoints)
  rooms.next = room
  realEditors.isOn = true
  const root = await mountedSurface(versions)
  await vi.waitFor(() => expect(root.querySelector('.ProseMirror')).not.toBeNull())
  const element = root.querySelector<EditorElement>('.ProseMirror')!
  return { server, endpoints, room, root, editor: element.editor }
}

function pictures(editor: EditorElement['editor']) {
  return imagesIn(editor.getJSON()).map(
    (image) => image.attrs?.error ?? image.attrs?.src ?? 'uploading',
  )
}

function headerState(root: Element) {
  return root.querySelector('[data-save-state]')!.textContent
}

function picture() {
  return new File([new Uint8Array([137, 80, 78, 71])], 'chart.png', { type: 'image/png' })
}

function leaveWarns() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('a picture that is still uploading', () => {
  it('keeps the header on Saving until the picture is in, and a version taken meanwhile has it', async () => {
    const finishes = heldUploads()
    const taken: unknown[][] = []
    const create = vi.fn(async () => {
      taken.push(savedPictures(server))
      return {}
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<p>back then</p>')),
    )
    const { server, endpoints, room, root, editor } = await openedOnServer(
      fromPartial<Versions>({ ...oneVersion, create, contentUrl: () => '/version/3' }),
    )
    const seen: string[] = []
    new MutationObserver(() => {
      const state = headerState(root)
      const suffix = pictures(editor).includes(PICTURE_URL) ? ' with picture' : ''
      seen.push(`${state}${suffix}`)
    }).observe(root.querySelector('[data-save-state]')!, {
      childList: true,
      characterData: true,
      subtree: true,
    })

    editor.commands.uploadImage(picture())
    await vi.waitFor(() => expect(finishes).toHaveLength(1))
    await vi.waitFor(() =>
      expect([room.status.saveState, savedPictures(server)]).toEqual(['clean', [null]]),
    )

    expect([headerState(root), leaveWarns()]).toEqual(['saving', true])

    const toasts: [unknown, unknown][] = []
    vi.spyOn(toast, 'success').mockImplementation((message) =>
      toasts.push([message, savedPictures(server)]),
    )
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, metaKey: true }))

    root.querySelector<HTMLElement>('[data-save-version]')!.click()
    await vi.waitFor(() =>
      expect(root.querySelector('input[aria-label="Version name"]')).not.toBeNull(),
    )
    const name = root.querySelector<HTMLInputElement>('input[aria-label="Version name"]')!
    name.value = 'With chart'
    name.dispatchEvent(new Event('input'))
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))

    finishes[0]('done')
    await vi.waitFor(() => expect(create).toHaveBeenCalledWith('named', 'With chart'))
    await vi.waitFor(() => expect(headerState(root)).toBe('clean'))

    expect([taken, seen.includes('clean'), leaveWarns()]).toEqual([[[PICTURE_URL]], false, false])
    expect(toasts.filter(([message]) => message === 'Saved document')).toEqual([
      ['Saved document', [PICTURE_URL]],
    ])
    expect(seen.at(-1)).toBe('clean with picture')

    const beforeRestoring: unknown[] = []
    const { beginRestore } = endpoints
    endpoints.beginRestore = async (...args) => {
      beforeRestoring.push(savedPictures(server))
      return beginRestore(...args)
    }

    editor.commands.uploadImage(picture())
    await vi.waitFor(() => expect(finishes).toHaveLength(2))
    await vi.waitFor(() =>
      expect([room.status.saveState, savedPictures(server).includes(null)]).toEqual([
        'clean',
        true,
      ]),
    )
    versionRow(root, 'Before review').click()
    await vi.waitFor(() => expect(buttonLabelled(root, 'Restore this version')).toBeTruthy())
    buttonLabelled(root, 'Restore this version')!.click()
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve))

    finishes[1]('done')
    await vi.waitFor(() => expect(beforeRestoring).toHaveLength(1))
    expect(beforeRestoring).toEqual([[PICTURE_URL, PICTURE_URL]])
  })

  it('goes back to Saved when the upload fails or is cancelled', async () => {
    const finishes = heldUploads()
    const { room, root, editor } = await openedOnServer()

    editor.commands.uploadImage(picture())
    await vi.waitFor(() => expect(finishes).toHaveLength(1))
    finishes[0]('failed')
    await vi.waitFor(() => expect(pictures(editor)).toEqual(['Failed']))
    await vi.waitFor(() =>
      expect([room.status.saveState, headerState(root)]).toEqual(['clean', 'clean']),
    )

    editor.commands.uploadImage(picture())
    await vi.waitFor(() => expect(finishes).toHaveLength(2))
    await vi.waitFor(() => expect(room.status.saveState).toBe('clean'))
    buttonLabelled(root, 'Cancel upload')!.click()
    await vi.waitFor(() => expect(pictures(editor)).toEqual(['Failed']))

    await vi.waitFor(() =>
      expect([room.status.saveState, headerState(root)]).toEqual(['clean', 'clean']),
    )
    expect(leaveWarns()).toBe(false)
  })
})
