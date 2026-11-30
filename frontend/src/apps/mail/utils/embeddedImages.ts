import type { Transaction } from '@tiptap/pm/state'

import { randomString } from '@/apps/mail/utils'

export const uploadEmbeddedImages = async (
  html: string,
  upload: (file: File) => Promise<{ file_url: string }>,
) => {
  const fileUrls = new Map<string, string>()
  const failures = new Map<string, unknown>()
  for (const url of new Set(embeddedImagesIn(html).map((image) => image.url))) {
    try {
      const file = fileOf(url)
      if (file) fileUrls.set(url, (await upload(file)).file_url)
      else failures.set(url, undefined)
    } catch (error) {
      failures.set(url, error)
    }
  }
  return {
    uploaded: fileUrls.size > 0,
    failures,
    inHtml: (current: string) => (fileUrls.size ? pointAtFiles(current, fileUrls) : current),
    inDocument: (tr: Transaction) => {
      tr.doc.descendants((node, pos) => {
        const fileUrl = node.type.name === 'image' && fileUrls.get(node.attrs.src)
        if (!fileUrl) return
        tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          src: fileUrl,
          'data-cid': node.attrs['data-cid'] || randomString(10),
        })
      })
      return tr.docChanged
    },
  }
}

export const embeddedImagesIn = (html: string) => {
  if (!/data:/i.test(html)) return []
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return [...doc.querySelectorAll('img')].flatMap((image, index) => {
    const url = image.getAttribute('src') ?? ''
    if (!/^data:/i.test(url.trim())) return []
    const name = nameIn(url) || image.getAttribute('alt')?.trim() || ''
    return [{ url, name, position: index + 1 }]
  })
}

const nameIn = (url: string) => {
  const parameters = url.slice(0, url.indexOf(',')).split(';').slice(1)
  const name = parameters.find((parameter) => parameter.startsWith('name='))?.slice(5)
  if (!name) return ''
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

const pointAtFiles = (html: string, fileUrls: Map<string, string>) => {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let changed = false
  for (const image of doc.querySelectorAll('img')) {
    const fileUrl = fileUrls.get(image.getAttribute('src') ?? '')
    if (!fileUrl) continue
    image.setAttribute('src', fileUrl)
    if (!image.getAttribute('data-cid')) image.setAttribute('data-cid', randomString(10))
    changed = true
  }
  return changed ? doc.body.innerHTML : html
}

const fileOf = (url: string) => {
  const match = /^data:([^,]*),(.*)$/is.exec(url.trim().split('#')[0])
  if (!match) return
  const header = match[1].trim()
  const base64 = /;\s*base64$/i.test(header)
  const type = header.split(';')[0].trim().toLowerCase()
  if (!type.startsWith('image/')) return
  const bytes = base64 ? base64Decoded(percentDecoded(match[2])) : percentDecoded(match[2])
  if (!bytes) return
  const extension = type.split('/')[1].split('+')[0]
  return new File([bytes], `image.${extension}`, { type })
}

const percentDecoded = (text: string) => {
  const encoded = new TextEncoder().encode(text)
  if (!text.includes('%')) return encoded
  const bytes = new Uint8Array(encoded.length)
  let length = 0
  for (let i = 0; i < encoded.length; i++) {
    const hex = encoded[i] === 0x25 && String.fromCharCode(encoded[i + 1], encoded[i + 2])
    if (hex && /^[0-9a-f]{2}$/i.test(hex)) {
      bytes[length++] = parseInt(hex, 16)
      i += 2
    } else bytes[length++] = encoded[i]
  }
  return bytes.subarray(0, length)
}

const base64Decoded = (text: Uint8Array<ArrayBuffer>) => {
  try {
    const decoded = atob(new TextDecoder('latin1').decode(text))
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i)
    return bytes
  } catch {
    return
  }
}
