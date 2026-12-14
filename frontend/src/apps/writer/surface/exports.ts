import type { Editor } from '@tiptap/core'

import type { DocumentSession } from '@/apps/drive'
import { embedUrl, signedDriveFileUrl } from '@/apps/writer/drive'
import { driveFileNodeId } from '@/apps/writer/extensions/drive-files'
import { mediaNodeId } from '@/apps/writer/extensions/drive-media'
import { currentTabHTML } from '@/apps/writer/extensions/tabs'
import type { PictureFetch } from '@/apps/writer/utils/docxexporter'

type ExportCredentials = Pick<
  DocumentSession['credentials'],
  'fetch' | 'heldContext' | 'heldContextFor'
>

export type ExportScope = 'document' | 'tab'

const MEDIA_EXTENSIONS = new Map<string, string>(
  Object.entries({
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/bmp': 'bmp',
    'image/tiff': 'tiff',
  }),
)

export interface MarkdownExport {
  markdown: string
  media: { path: string; blob: Blob }[]
}

export function exportHTML(editor: Editor, scope: ExportScope): string {
  return scope === 'tab' ? currentTabHTML(editor) : editor.getHTML()
}

export async function downloadHTML(html: string, name: string): Promise<void> {
  const { saveAs } = await import('file-saver')
  const stem = fileStem(name)
  saveAs(new Blob([html], { type: 'text/html;charset=utf-8' }), `${stem}.html`)
}

function fileStem(title: string): string {
  return title.replace(/[<>:"/\\|?*]/g, '').trim() || 'Document'
}

function pictureFetch(credentials: ExportCredentials): PictureFetch {
  const fileUrl = signedDriveFileUrl(credentials)
  return async (image) => {
    const src = image.getAttribute('src') ?? ''
    const id = mediaNodeId(src, image.getAttribute('data-node'))
    if (id) return credentials.fetch(embedUrl(id))
    const node = driveFileNodeId(src)
    return fetch(node ? await fileUrl(node) : src)
  }
}

export async function toMarkdown(
  html: string,
  credentials: ExportCredentials,
): Promise<MarkdownExport> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const media: MarkdownExport['media'] = []
  const fetchPicture = pictureFetch(credentials)
  for (const image of page.body.querySelectorAll('img')) {
    const src = image.getAttribute('src')
    if (!mediaNodeId(src, image.getAttribute('data-node')) && !driveFileNodeId(src)) continue
    const response = await fetchPicture(image).catch(() => null)
    if (!response?.ok) continue
    const blob = await response.blob()
    const path = `images/${media.length + 1}.${MEDIA_EXTENSIONS.get(blob.type) ?? 'png'}`
    image.setAttribute('src', path)
    media.push({ path, blob })
  }

  const { markdownOf } = await import('@/apps/writer/collab/markdown')
  return { markdown: markdownOf(page.body), media }
}

export async function downloadMarkdown(
  html: string,
  title: string,
  credentials: ExportCredentials,
): Promise<void> {
  const [{ markdown, media }, { saveAs }] = await Promise.all([
    toMarkdown(html, credentials),
    import('file-saver'),
  ])
  const stem = fileStem(title)
  const text = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  if (!media.length) {
    saveAs(text, `${stem}.md`)
    return
  }
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  zip.file(`${stem}.md`, text)
  for (const { path, blob } of media) zip.file(path, blob)
  saveAs(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), `${stem}.zip`)
}

export async function downloadDocx(
  html: string,
  title: string,
  settings: Record<string, unknown>,
  credentials: ExportCredentials,
): Promise<void> {
  const { downloadDocxFromHtml } = await import('@/apps/writer/utils/docxexporter')
  await downloadDocxFromHtml(html, `${fileStem(title)}.docx`, settings, pictureFetch(credentials))
}
