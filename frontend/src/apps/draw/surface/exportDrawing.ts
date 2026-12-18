import shantellFont from '../assets/ShantellSans-Normal-Regular.woff2?url'
import {
  exportShapes,
  pictureSources,
  renderExportSvg,
  usesFont,
  type ExportFont,
  type RenderedExport,
} from '../canvas/export'
import type { Scene } from '../canvas/selection'

export type ExportFormat = 'png' | 'svg'

export const PNG_SCALE = 2
const MAX_CANVAS_SIDE = 16384
const MAX_CANVAS_AREA = 16384 * 8192
const PICTURE_WAIT_MS = 5000
const PICTURE_POLL_MS = 100

type Fetch = (url: string) => Promise<Response>

export type ExportRequest = {
  scene: Scene
  selection: readonly string[]
  format: ExportFormat
  transparent?: boolean
  pictureUrl: (source: string) => string
  fetch: Fetch
  wait?: (ms: number) => Promise<void>
}

export type ExportResult = { file: Blob | null; missing: string[] }

export function canExport(scene: Scene, selection: readonly string[]): boolean {
  return exportShapes(scene, selection).length > 0
}

export async function exportDrawing(request: ExportRequest): Promise<ExportResult | undefined> {
  const fetchFile = request.fetch
  const shapes = exportShapes(request.scene, request.selection)
  if (!shapes.length) return
  const sources = pictureSources(shapes)
  const [pictures, fonts] = await Promise.all([
    loadPictures(sources, request.pictureUrl, fetchFile, request.wait ?? sleep),
    loadFonts(shapes, fetchFile),
  ])
  const missing = sources.filter((source) => !pictures.get(source))
  const rendered = renderExportSvg(shapes, {
    pictures,
    fonts,
    background: request.format === 'png' && request.transparent ? null : undefined,
  })
  if (!rendered) return { file: null, missing }
  const svg = new Blob([rendered.svg], { type: 'image/svg+xml' })
  return { file: request.format === 'svg' ? svg : await rasterize(svg, rendered), missing }
}

export async function loadPictures(
  sources: readonly string[],
  pictureUrl: (source: string) => string,
  fetchFile: Fetch,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<Map<string, string>> {
  const loaded = await Promise.all(
    sources.map(async (source) => {
      try {
        const url = await shownUrl(source, pictureUrl, wait)
        if (!url) return [source, ''] as const
        if (url.startsWith('data:')) return [source, url] as const
        return [source, await dataUrl(fetchFile, url)] as const
      } catch {
        return [source, ''] as const
      }
    }),
  )
  return new Map(loaded)
}

async function shownUrl(
  source: string,
  pictureUrl: (source: string) => string,
  wait: (ms: number) => Promise<void>,
): Promise<string> {
  for (let waited = 0; ; waited += PICTURE_POLL_MS) {
    const url = pictureUrl(source)
    if (url || waited >= PICTURE_WAIT_MS) return url
    await wait(PICTURE_POLL_MS)
  }
}

async function loadFonts(
  shapes: Parameters<typeof usesFont>[0],
  fetchFile: Fetch,
): Promise<ExportFont[]> {
  const wanted: Promise<ExportFont[]>[] = []
  if (usesFont(shapes, 'shantell')) {
    wanted.push(
      dataUrl(fetchFile, shantellFont).then(
        (source) => [{ family: 'Shantell', source }],
        () => [],
      ),
    )
  }
  if (usesFont(shapes, 'inter')) wanted.push(pageFonts('InterVar', fetchFile))
  return (await Promise.all(wanted)).flat()
}

async function pageFonts(family: string, fetchFile: Fetch): Promise<ExportFont[]> {
  const faces: Promise<ExportFont | undefined>[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      if (rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim() !== family)
        continue
      const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(rule.style.getPropertyValue('src'))?.[1]
      if (!url) continue
      const resolved = new URL(url, sheet.href ?? location.href).href
      faces.push(
        dataUrl(fetchFile, resolved).then(
          (source) => ({
            family,
            source,
            weight: rule.style.getPropertyValue('font-weight') || undefined,
            style: rule.style.getPropertyValue('font-style') || undefined,
          }),
          () => undefined,
        ),
      )
    }
  }
  return (await Promise.all(faces)).filter((face): face is ExportFont => !!face)
}

async function dataUrl(fetchFile: Fetch, url: string): Promise<string> {
  const response = await fetchFile(url)
  if (!response.ok) throw new Error(`${response.status}`)
  const type = response.headers.get('content-type')?.split(';')[0] || 'application/octet-stream'
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return `data:${type};base64,${btoa(binary)}`
}

export function pngScale(width: number, height: number): number {
  return Math.min(
    PNG_SCALE,
    MAX_CANVAS_SIDE / width,
    MAX_CANVAS_SIDE / height,
    Math.sqrt(MAX_CANVAS_AREA / (width * height)),
  )
}

async function rasterize(svg: Blob, rendered: RenderedExport): Promise<Blob> {
  const url = URL.createObjectURL(svg)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = pngScale(rendered.width, rendered.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(rendered.width * scale))
    canvas.height = Math.max(1, Math.round(rendered.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No PNG'))), 'image/png'),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
