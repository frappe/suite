import { api } from '@/api'
import { documentSessionUrls } from '@/apps/drive'
import { buildUrl } from '@/platform/transport'

type MediaElement = { type?: string; src?: string; poster?: string }
type Slide = { elements?: MediaElement[] }

export type MediaSource = { slideIndex: number; src: string }

const imageSources = (element: MediaElement): string[] => {
  if (element.type === 'image') return [element.src ?? '', element.poster ?? '']
  if (element.type === 'video') return [element.poster ?? '']
  return []
}

export const collectMediaSources = (slides: Slide[]): MediaSource[] => {
  const seen = new Set<string>()
  const sources: MediaSource[] = []

  slides.forEach((slide, slideIndex) => {
    for (const element of slide.elements || []) {
      for (const src of imageSources(element)) {
        if (!src || seen.has(src)) continue
        seen.add(src)
        sources.push({ slideIndex, src })
      }
    }
  })

  return sources
}

export function mediaListUrl(node: string): string {
  return buildUrl(api.drive.nodes.media, { node })
}

export function presentationUrl(presentationId: string): string {
  return buildUrl(api.slides.documents.get, { name: presentationId })
}

export function startupUrls(
  node: string,
  presentationId: string,
  { readonly, composite }: { readonly: boolean; composite: boolean },
): string[] {
  const urls = [presentationUrl(presentationId)]
  if (readonly && composite) {
    urls.push(buildUrl(api.slides.documents.composite, { name: presentationId }))
  }

  urls.push(...documentSessionUrls(node))
  return urls
}

const ENTRY_ASSETS = 'script[type="module"][src], link[rel="modulepreload"], link[rel="stylesheet"]'

export function entryAssets(html: string): string[] {
  return [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll(ENTRY_ASSETS)]
    .flatMap((element) => {
      const mappedValue = new URL(
        element.getAttribute('src') ?? element.getAttribute('href') ?? '',
        location.origin,
      )
      return mappedValue.origin === location.origin ? [mappedValue] : []
    })
    .map((url) => url.pathname)
}
