export const MEDIA_CACHE_NAME = 'slides-media'
export const API_CACHE_NAME = 'slides-api'
export const ASSETS_CACHE_NAME = 'slides-assets'
export const SHELL_CACHE_NAME = 'slides-shell'
export const PINNED_CACHE_NAME = 'slides-pinned'
export const VISITED_CACHE_NAME = 'slides-visited'

export const PIN_HEADER = 'x-slides-pin'

export function withCachedTime(response) {
  const headers = new Headers(response.headers)
  headers.set('x-cached-time', Date.now().toString())

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

const OUT_OF_SPACE_ERRORS = [
  'QuotaExceededError',
  'InvalidAccessError',
  'DataError',
  'UnknownError',
]

export function isOutOfSpace(err) {
  return OUT_OF_SPACE_ERRORS.includes(err?.name)
}

export const VISITED_NODE_HEADER = 'x-visited-node'

export const VISITED_SHELL_KEY = '/slides-visited-shell'

export const RECORD_PREFIX = 'slides-offline-copy:'

export const DRAFTS_DB_NAME = 'slides-db'
export function draftsDbName(user) {
  return `${DRAFTS_DB_NAME}:${user}`
}

export const USER_CACHE_NAMES = [
  SHELL_CACHE_NAME,
  API_CACHE_NAME,
  MEDIA_CACHE_NAME,
  PINNED_CACHE_NAME,
  VISITED_CACHE_NAME,
]
