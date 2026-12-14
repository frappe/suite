import { Editor } from '@tiptap/core'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { driveFileContent, type DriveFile } from '../components/core-editor/driveFileContent'
import { writerEditorExtensions } from '../editor-extensions'
import { previewEditor } from '../utils/preview-editor'

vi.mock('@/apps/writer/utils', () => ({ insertTemplate: () => {} }))
vi.mock('@/apps/writer/resources', () => ({ getTemplates: {} }))

const file = (name: string, title: string, mime: string | null, kind = 'file'): DriveFile => ({
  name,
  title,
  kind,
  mime,
})

Element.prototype.scrollIntoView = vi.fn()

let editor: Editor | undefined
afterEach(() => {
  editor?.destroy()
  editor = undefined
})

function writerEditor(
  content: string,
  picked?: () => Promise<DriveFile | undefined>,
  driveFileUrl?: (node: string) => Promise<string>,
) {
  editor = new Editor({
    element: document.createElement('div'),
    content,
    extensions: writerEditorExtensions({
      isCollaborative: false,
      onCommentActivated: () => {},
      onAnchors: () => {},
      scrollParent: () => window,
      media: null,
      driveFileUrl,
      pickDriveFile:
        picked &&
        (async () => {
          const file = await picked()
          return file && driveFileContent(file)
        }),
    }),
  })
  return editor
}

async function insertPicked(picked: DriveFile | undefined, content = '<p>See:</p>') {
  const writer = writerEditor(content, async () => picked)
  writer.commands.setTextSelection(writer.state.doc.firstChild!.nodeSize - 1)
  expect(writer.commands.insertFromDrive()).toBe(true)
  await vi.waitFor(() => expect(writer.getHTML()).not.toBe(content))
  return writer.getHTML()
}

describe('inserting a Drive file', () => {
  it('shows a picture through Drive, so each reader loads it with their own access', async () => {
    const html = await insertPicked(file('pic1', 'Floor plan.png', 'image/png'))

    expect(html).toContain('<img src="/api/suite/drive/nodes/pic1/content" alt="Floor plan.png"')
  })

  it('plays a video through Drive', async () => {
    const html = await insertPicked(file('vid1', 'Demo.mp4', 'video/mp4'))

    expect(html).toMatch(/<video src="\/api\/suite\/drive\/nodes\/vid1\/content" title="Demo.mp4"/)
  })

  it('links any other file by its title', async () => {
    const html = await insertPicked(file('pdf1', 'Q3 report.pdf', 'application/pdf'))

    expect(html).toMatch(
      /<p>See:<a [^>]*href="\/d\/pdf1\/q3-report-pdf"[^>]*>Q3 report.pdf<\/a><\/p>/,
    )
  })

  it('links a document, whatever its stored type', async () => {
    const html = await insertPicked(file('doc1', 'Roadmap', null, 'document'))

    expect(html).toContain('href="/d/doc1/roadmap"')
  })

  it('turns selected text into the link instead of adding the title', async () => {
    const writer = writerEditor('<p>the report</p>', async () =>
      file('pdf1', 'Q3 report.pdf', 'application/pdf'),
    )
    writer.commands.setTextSelection({ from: 5, to: 11 })
    writer.commands.insertFromDrive()

    await vi.waitFor(() => expect(writer.getHTML()).toContain('</a>'))
    expect(writer.getHTML()).toMatch(
      /<p>the <a [^>]*href="\/d\/pdf1\/q3-report-pdf"[^>]*>report<\/a><\/p>/,
    )
  })

  it('changes nothing when the picker is cancelled', async () => {
    const pick = vi.fn(async () => undefined)
    const writer = writerEditor('<p>See:</p>', pick)
    writer.commands.insertFromDrive()

    await vi.waitFor(() => expect(pick).toHaveBeenCalledOnce())
    await Promise.resolve()
    expect(writer.getHTML()).toBe('<p>See:</p>')
  })

  it('is off where no Drive picker is available', () => {
    expect(writerEditor('<p></p>').can().insertFromDrive()).toBe(false)
  })
})

describe('a Drive file the reader cannot load', () => {
  it('shows a placeholder of the same size in place of the picture', async () => {
    const writer = writerEditor(
      '<p><img src="/api/suite/drive/nodes/pic1/content" width="400" height="260"></p>',
    )
    const picture = writer.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))

    expect(picture.dataset.mediaState).toBe('unavailable')
    expect(picture.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/)
    expect(decodeURIComponent(picture.src)).toContain('This Drive file is not available to you')
    expect([picture.getAttribute('width'), picture.getAttribute('height')]).toEqual(['400', '260'])
  })

  it('leaves a failed picture that is not a Drive file alone', () => {
    const writer = writerEditor('<p><img src="https://example.com/a.png"></p>')
    const picture = writer.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))

    expect(picture.getAttribute('src')).toBe('https://example.com/a.png')
  })
})

describe('a Drive file the reader holds only through a share link', () => {
  const signer = (refused: readonly string[] = []) => {
    const signed: string[] = []
    const sign = async (node: string) => {
      signed.push(node)
      if (refused.includes(node)) throw new Error('Not found')
      return `https://bucket.example/${node}?sig${signed.length}`
    }
    return { signed, sign }
  }

  it('shows the picture from the URL Drive signs for the reader, and saves the Drive address', async () => {
    const { signed, sign } = signer()
    const content = '<p><img src="/api/suite/drive/nodes/pic%201/content" alt="Plan"></p>'
    const writer = writerEditor(content, undefined, sign)
    const picture = writer.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))

    await vi.waitFor(() =>
      expect(picture.getAttribute('src')).toBe('https://bucket.example/pic 1?sig1'),
    )
    expect(signed).toEqual(['pic 1'])
    expect(picture.dataset.mediaState).toBeUndefined()
    expect(writer.getHTML()).toContain('src="/api/suite/drive/nodes/pic%201/content"')
  })

  it('shows the placeholder when Drive will not sign the file for the reader', async () => {
    const writer = writerEditor(
      '<p><img src="/api/suite/drive/nodes/pic2/content"></p>',
      undefined,
      signer(['pic2']).sign,
    )
    const picture = writer.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))

    await vi.waitFor(() => expect(picture.dataset.mediaState).toBe('unavailable'))
    expect(writer.getHTML()).toContain('src="/api/suite/drive/nodes/pic2/content"')
  })

  it('signs a playing video again when its URL runs out, and resumes where it was', async () => {
    const { signed, sign } = signer()
    const writer = writerEditor(
      '<video src="/api/suite/drive/nodes/vid1/content"></video>',
      undefined,
      sign,
    )
    const video = writer.view.dom.querySelector('video')!
    video.dispatchEvent(new Event('error'))
    await vi.waitFor(() =>
      expect(video.getAttribute('src')).toBe('https://bucket.example/vid1?sig1'),
    )
    video.dispatchEvent(new Event('loadeddata'))
    video.currentTime = 42

    video.dispatchEvent(new Event('error'))
    await vi.waitFor(() =>
      expect(video.getAttribute('src')).toBe('https://bucket.example/vid1?sig2'),
    )
    video.currentTime = 0
    video.dispatchEvent(new Event('loadeddata'))

    expect(video.currentTime).toBe(42)
    expect(signed).toEqual(['vid1', 'vid1'])
  })

  it('gives up with the placeholder when a newly signed URL fails before it loads', async () => {
    const { signed, sign } = signer()
    const writer = writerEditor(
      '<p><img src="/api/suite/drive/nodes/pic3/content"></p>',
      undefined,
      sign,
    )
    const picture = writer.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))
    await vi.waitFor(() =>
      expect(picture.getAttribute('src')).toBe('https://bucket.example/pic3?sig1'),
    )

    picture.dispatchEvent(new Event('error'))

    await vi.waitFor(() => expect(picture.dataset.mediaState).toBe('unavailable'))
    expect(signed).toEqual(['pic3'])
  })

  it('signs a Drive picture in a version preview editor too', async () => {
    const { signed, sign } = signer()
    editor = previewEditor(
      '<p><img src="/api/suite/drive/nodes/pic4/content"></p>',
      null,
      () => {},
      sign,
    )
    const picture = editor.view.dom.querySelector('img')!
    picture.dispatchEvent(new Event('error'))

    await vi.waitFor(() =>
      expect(picture.getAttribute('src')).toBe('https://bucket.example/pic4?sig1'),
    )
    expect(signed).toEqual(['pic4'])
  })
})
