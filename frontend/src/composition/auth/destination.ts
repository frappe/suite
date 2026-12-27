export function signInDestination(requested: unknown): string {
  if (typeof requested !== 'string') return '/home'
  const url = parse(requested)
  if (url?.host !== window.location.host) return '/home'
  if (url.pathname === '/login' || url.pathname.startsWith('//')) return '/home'
  return url.pathname + url.search + url.hash
}

function parse(requested: string): URL | null {
  try {
    return new URL(requested, window.location.origin)
  } catch {
    return null
  }
}
