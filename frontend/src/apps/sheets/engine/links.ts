const BARE_TLDS = new Set([
  'com',
  'org',
  'net',
  'io',
  'dev',
  'ai',
  'app',
  'co',
  'in',
  'uk',
  'us',
  'de',
  'fr',
  'es',
  'it',
  'nl',
  'au',
  'ca',
  'jp',
  'br',
  'edu',
  'gov',
  'me',
  'so',
  'sh',
  'xyz',
  'info',
  'biz',
  'cloud',
  'tech',
  'site',
])

const SCHEME_RE = /^https?:\/\/[^\s]+$/i
const WWW_RE = /^www\.[^\s]+\.[^\s]+$/i
const DOMAIN_RE = /^([a-z0-9-]+\.)+([a-z]{2,24})(\/[^\s]*|\?[^\s]*|#[^\s]*)?$/i

export function detectHyperlink(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim()
  if (!v || /\s/.test(v) || v.startsWith('=')) return null
  if (SCHEME_RE.test(v)) return v
  if (v.includes('@')) return null
  if (WWW_RE.test(v)) return 'https://' + v
  const m = v.match(DOMAIN_RE)
  if (m && BARE_TLDS.has((m[2] ?? '').toLowerCase())) return 'https://' + v
  return null
}

export function isAutoLinkText(text: unknown, url: string | null | undefined): boolean {
  if (!url) return false
  const detected = detectHyperlink(String(text ?? ''))
  return detected === url
}
