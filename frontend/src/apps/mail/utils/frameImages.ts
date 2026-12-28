import { INLINE_PARTS } from '@/apps/mail/utils/mailDocumentPolicy'

const NOT_YET =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='0' height='0'/%3E"

const inlinePartUrl = (src: string): string | null => {
  try {
    const url = new URL(src, window.location.origin)
    return url.origin === window.location.origin && url.pathname === INLINE_PARTS ? url.href : null
  } catch {
    return null
  }
}

export const heldInlineImages = (doc: Document): string[] => {
  const held: string[] = []
  doc.querySelectorAll('img[src]').forEach((image) => {
    const url = inlinePartUrl(image.getAttribute('src') ?? '')
    if (!url) return
    image.setAttribute('src', NOT_YET)
    image.setAttribute('data-inline-image', String(held.length))
    held.push(url)
  })
  return held
}

export const sendInlineImages = (images: readonly string[], frame: Window) =>
  images.forEach(async (url, index) => {
    const image = await fetch(url, { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.blob() : null))
      .catch(() => null)
    if (image) frame.postMessage({ type: 'inline-image', index, image }, '*')
  })
