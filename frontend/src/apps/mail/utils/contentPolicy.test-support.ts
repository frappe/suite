const DIRECTIVES = {
  img: ['img-src', 'default-src'],
  font: ['font-src', 'default-src'],
  style: ['style-src-elem', 'style-src', 'default-src'],
  media: ['media-src', 'default-src'],
  connect: ['connect-src', 'default-src'],
  frame: ['frame-src', 'child-src', 'default-src'],
  object: ['object-src', 'default-src'],
  prefetch: ['default-src'],
  script: ['script-src-elem', 'script-src', 'default-src'],
} as const

export type Fetch = keyof typeof DIRECTIVES

export const headPolicy = (doc: Document): Map<string, string[]> | undefined => {
  const first = doc.head.firstElementChild
  if (first?.getAttribute('http-equiv')?.toLowerCase() !== 'content-security-policy') return
  return new Map(
    (first.getAttribute('content') ?? '')
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name.toLowerCase(), sources]),
  )
}

const sourcesFor = (policy: Map<string, string[]>, fetch: Fetch) =>
  DIRECTIVES[fetch].map((name) => policy.get(name)).find((sources) => sources !== undefined)

const DEFAULT_PORT = new Map([
  ['http:', '80'],
  ['https:', '443'],
  ['ws:', '80'],
  ['wss:', '443'],
])
const portOf = (url: URL) => url.port || (DEFAULT_PORT.get(url.protocol) ?? '')

const HOST_SOURCE = /^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*|(?:\*\.)?[^/:]+)(?::(\d+|\*))?(\/.*)?$/

const matchesHost = (source: string, url: URL) => {
  const parts = HOST_SOURCE.exec(source)
  if (!parts) return false
  const [, scheme, host, port, path] = parts
  if (scheme ? url.protocol !== `${scheme}:` : !/^https?:$/.test(url.protocol)) return false
  if (host.startsWith('*.') ? !url.hostname.endsWith(host.slice(1)) : host !== url.hostname)
    return false
  if (port !== '*' && (port ?? DEFAULT_PORT.get(url.protocol)) !== portOf(url)) return false
  if (!path) return true
  return path.endsWith('/') ? url.pathname.startsWith(path) : url.pathname === path
}

const matches = (source: string, url: URL, self: string) => {
  const lower = source.toLowerCase()
  if (lower === "'self'") return url.origin === self
  if (lower === '*') return /^(https?|wss?):$/.test(url.protocol)
  if (/^[a-z][a-z0-9+.-]*:$/.test(lower)) return url.protocol === lower
  if (lower.startsWith("'")) return false
  return matchesHost(source, url)
}

export const allowsLoad = (
  policy: Map<string, string[]> | undefined,
  fetch: Fetch,
  url: string,
  self: string,
) => {
  const sources = policy && sourcesFor(policy, fetch)
  if (!sources) return true
  const target = new URL(url, self)
  return sources.some((source) => matches(source, target, self))
}

export const allowsInline = (
  policy: Map<string, string[]> | undefined,
  fetch: 'script' | 'style',
  nonce?: string,
) => {
  const sources = policy && sourcesFor(policy, fetch)
  if (!sources) return true
  if (nonce && sources.includes(`'nonce-${nonce}'`)) return true
  const keyed = sources.some((source) => /^'(nonce|sha(256|384|512))-/.test(source))
  return !keyed && sources.includes("'unsafe-inline'")
}
