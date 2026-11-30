import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'

import { rememberDriveLink } from '@/apps/drive'

type Remember = (token: string, node: string) => void

export interface SplitFragment {
  token: string | null
  rest: string
  hadLink: boolean
}

export function splitLinkFragment(hash: string): SplitFragment {
  const parts = hash.replace(/^#/, '').split('&')
  let token: string | null = null
  let hadLink = false
  const kept = parts.filter((part) => {
    const separator = part.indexOf('=')
    const key = separator === -1 ? part : part.slice(0, separator)
    if (safeDecode(key) !== 'link') return part !== ''
    hadLink = true
    const value = separator === -1 ? '' : safeDecode(part.slice(separator + 1))
    if (value && token === null) token = value
    return false
  })
  return { token, hadLink, rest: kept.length ? `#${kept.join('&')}` : '' }
}

export function takeLinkFragment(
  to: Pick<RouteLocationNormalized, 'hash' | 'params' | 'path' | 'query'>,
  remember: Remember = rememberDriveLink,
): RouteLocationRaw | null {
  const { token, rest, hadLink } = splitLinkFragment(to.hash)
  if (!hadLink) return null
  const node = to.params.node
  if (token && typeof node === 'string' && node) remember(token, node)
  return { path: to.path, query: to.query, hash: rest, replace: true }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}
