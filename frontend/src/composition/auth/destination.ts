export function signInDestination(requested: unknown): string {
  if (typeof requested !== 'string' || !requested.startsWith('/')) return '/home'
  const url = parse(requested)
  if (url?.origin !== window.location.origin) return '/home'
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
