export function signInDestination(requested: unknown): string {
  if (typeof requested !== 'string' || !requested.startsWith('/')) return '/home'
  const url = new URL(requested, window.location.origin)
  if (url.origin !== window.location.origin || url.pathname === '/login') return '/home'
  return url.pathname + url.search + url.hash
}
