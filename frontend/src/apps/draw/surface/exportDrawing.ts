import {
  exportShapes,
  fontsUsed,
  pictureSources,
  renderExportSvg,
  type ExportFont,
  type RenderedExport,
} from '../canvas/export'
import type { Scene } from '../canvas/selection'

export type ExportFormat = 'png' | 'svg'

export const PNG_SCALE = 2
const MAX_CANVAS_SIDE = 16384
const MAX_CANVAS_AREA = 16384 * 8192

type Fetch = (url: string) => Promise<Response>

export type ExportRequest = {
  scene: Scene
  selection: readonly string[]
  format: ExportFormat
  transparent?: boolean
  loadPicture: (source: string) => Promise<string>
  fetch: Fetch
}

export type ExportResult = { file: Blob | null; missing: string[] }

export function canExport(scene: Scene, selection: readonly string[]): boolean {
  return exportShapes(scene, selection).length > 0
}

export async function exportDrawing(request: ExportRequest): Promise<ExportResult> {
  const shapes = exportShapes(request.scene, request.selection)
  const sources = pictureSources(shapes)
  const [pictures, fonts] = await Promise.all([
    loadPictures(sources, request.loadPicture, request.fetch),
    loadFonts(fontsUsed(shapes), request.fetch),
  ])
  const missing = sources.filter((source) => !pictures.get(source))
  const rendered = renderExportSvg(shapes, {
    pictures,
    fonts,
    transparent: request.format === 'png' && request.transparent,
  })
  if (!rendered) return { file: null, missing }
  const svg = new Blob([rendered.svg], { type: 'image/svg+xml' })
  return { file: request.format === 'svg' ? svg : await rasterize(svg, rendered), missing }
}

export async function loadPictures(
  sources: readonly string[],
  loadPicture: (source: string) => Promise<string>,
  fetchFile: Fetch,
): Promise<Map<string, string>> {
  const loaded = await Promise.all(
    sources.map(async (source) => {
      try {
        const url = await loadPicture(source)
        if (!url || url.startsWith('data:')) return [source, url] as const
        return [source, await dataUrl(fetchFile, url)] as const
      } catch {
        return [source, ''] as const
      }
    }),
  )
  return new Map(loaded)
}

async function loadFonts(families: readonly string[], fetchFile: Fetch): Promise<ExportFont[]> {
  if (!families.length) return []
  const wanted = new Set(families)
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
      const family = rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim()
      if (!wanted.has(family)) continue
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
