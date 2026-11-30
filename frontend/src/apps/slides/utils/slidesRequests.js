export const SLIDES_MEDIA_PARAM = 'slides_media'
export const MEDIA_PROXY_PATH = '/api/method/suite.slides.api.file.get_media_file'

const GUEST_HEADER = 'x-suite-guest'

export function isMedia(url) {
  return (
    url.pathname.startsWith(MEDIA_PROXY_PATH) ||
    (url.pathname.startsWith('/private/files/') && url.searchParams.has(SLIDES_MEDIA_PARAM))
  )
}

const isAPI = (url) => url.pathname.startsWith('/api/method/suite.slides.')

export const isBundleAsset = (url) =>
  url.pathname.startsWith('/assets/suite/frontend/assets/') && !url.pathname.endsWith('.map')
const isSlidesStatic = (url) => url.pathname.startsWith('/assets/suite/slides/')

const isSlidesPath = (pathname) => pathname === '/slides' || pathname.startsWith('/slides/')

const isFromSlidesPage = (request) => {
  if (!request.referrer) return false
  return isSlidesPath(new URL(request.referrer).pathname)
}

const isSlidesClient = (request, clientState) => {
  if (clientState === 'entered') return true
  return isFromSlidesPage(request) && clientState !== 'left'
}

function isShell(request, url) {
  return isSlidesPath(url.pathname) && request.mode === 'navigate'
}

export function shellKey(pathname) {
  const [key = null] = pathname.match(/^\/d\/[^/]+/) ?? []
  return key
}

const PINNED_DRIVE_READ = /^\/api\/suite\/drive\/nodes\/[^/]+(\/media)?$/

export function isPinnable(request, url) {
  if (request.mode === 'navigate') {
    return shellKey(url.pathname) !== null
  }

  return (
    PINNED_DRIVE_READ.test(url.pathname) ||
    url.pathname.startsWith('/private/files/') ||
    isAPI(url) ||
    isBundleAsset(url)
  )
}

export const getRequestType = (request, clientState) => {
  const url = new URL(request.url)
  if (isShell(request, url)) return 'shell'
  if (isMedia(url)) return 'media'
  if (isSlidesStatic(url)) return 'asset'
  if (!isSlidesClient(request, clientState)) return 'other'
  if (isAPI(url)) return 'api'
  if (isBundleAsset(url)) return 'asset'
  return 'other'
}

export const isMediaContentType = (response) => {
  const contentType = response.headers.get('Content-Type') || ''
  return ['image/', 'video/'].some((ct) => contentType.startsWith(ct))
}

export const isCacheable = (type, response) => {
  const contentType = response.headers.get('Content-Type') || ''
  if (type === 'media') return isMediaContentType(response)
  if (type === 'asset') {
    return !response.redirected && !contentType.startsWith('text/html')
  }
  if (type === 'shell') {
    return (
      !response.redirected &&
      contentType.startsWith('text/html') &&
      !response.headers.has(GUEST_HEADER)
    )
  }
  return !response.redirected && contentType.includes('application/json')
}
