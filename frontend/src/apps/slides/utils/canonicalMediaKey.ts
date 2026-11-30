import { MEDIA_PROXY_PATH } from './slidesRequests'

const parseUrl = (url: string): URL | null => {
  try {
    return new URL(url, 'https://slides.invalid')
  } catch {
    return null
  }
}

export const canonicalMediaKey = (url: string | null | undefined): string | null => {
  if (!url) return null

  const parsed = parseUrl(url)
  if (!parsed) return null

  if (parsed.pathname === MEDIA_PROXY_PATH) {
    return canonicalMediaKey(parsed.searchParams.get('src'))
  }

  if (parsed.pathname.startsWith('/files/')) return `/private${parsed.pathname}`
  if (parsed.pathname.startsWith('/private/files/')) return parsed.pathname

  return null
}
