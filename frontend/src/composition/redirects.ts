import { START_LOCATION, type RouteLocationNormalized, type RouteLocationRaw } from 'vue-router'

import table from './redirects.json'

interface Row {
  old: string
  new: string | null
  lookup: string | null
}

export interface OldPathAnswer {
  address: string | null
  serverLoad: boolean
}

const SERVER_PREFIXES = new Set(['sheets', 'slides'])
const ENCODED_SEPARATOR = /%2f|%5c|\\/i

const rowsByLength = new Map<number, Row[]>()
for (const row of [...table.rows].sort((a, b) => Number(!isExact(a)) - Number(!isExact(b)))) {
  const length = segmentsOf(row.old).length
  rowsByLength.set(length, [...(rowsByLength.get(length) ?? []), row])
}

export function resolveOldPath(path: string, query = ''): OldPathAnswer | null {
  if (ENCODED_SEPARATOR.test(path)) return null
  const segments = segmentsOf(path)
  for (const candidate of [segments, segments.slice(0, -1)]) {
    if (!candidate.length || candidate[0] === '') continue
    for (const row of rowsByLength.get(candidate.length) ?? []) {
      const params = match(row, candidate)
      if (params) return answer(row, params, query)
    }
  }
  return null
}

export function redirectOldPath(
  to: Pick<RouteLocationNormalized, 'path' | 'fullPath' | 'hash'>,
  from: RouteLocationNormalized,
  load: (url: string) => void = (url) => window.location.assign(url),
): RouteLocationRaw | false | null {
  const found = resolveOldPath(to.path, rawQuery(to.fullPath))
  if (!found) return null
  if (found.serverLoad && from !== START_LOCATION) {
    load(to.fullPath)
    return false
  }
  return found.address === null ? null : found.address + to.hash
}

function answer(row: Row, params: Record<string, string>, query: string): OldPathAnswer | null {
  if (row.lookup !== null) return { address: null, serverLoad: true }
  if (row.new === null) return null
  const address = row.new
    .split('/')
    .map((segment) => (segment.startsWith(':') ? params[segment.slice(1)] : segment))
    .join('/')
  const serverLoad = SERVER_PREFIXES.has(segmentsOf(row.old)[0]!) || address.startsWith('/l/')
  return { address: withQuery(address, query), serverLoad }
}

function match(row: Row, segments: string[]): Record<string, string> | null {
  const params: Record<string, string> = {}
  const pattern = segmentsOf(row.old)
  for (const [index, part] of pattern.entries()) {
    const segment = segments[index]!
    if (part.startsWith(':')) {
      if (!segment) return null
      params[part.slice(1)] = segment
    } else if (part !== segment) return null
  }
  return params
}

function withQuery(address: string, query: string): string {
  if (!query) return address
  const [base = '', own] = address.split('?', 2)
  if (!own) return `${address}?${query}`
  const ownKeys = new Set(own.split('&').map(keyOf))
  const carried = query.split('&').filter((pair) => pair && !ownKeys.has(keyOf(pair)))
  return `${base}?${[own, ...carried].join('&')}`
}

function keyOf(pair: string): string {
  const key = pair.split('=', 1)[0]!.replace(/\+/g, ' ')
  try {
    return decodeURIComponent(key)
  } catch {
    return key
  }
}

function rawQuery(fullPath: string): string {
  const withoutHash = fullPath.split('#', 1)[0]!
  const start = withoutHash.indexOf('?')
  return start === -1 ? '' : withoutHash.slice(start + 1)
}

function segmentsOf(path: string): string[] {
  return path.replace(/^\/+|\/+$/g, '').split('/')
}

function isExact(row: Row): boolean {
  return !segmentsOf(row.old).some((segment) => segment.startsWith(':'))
}
