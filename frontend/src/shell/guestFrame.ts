export function signInUrl(fullPath: string): string {
  const [pathAndQuery = ''] = fullPath.split('#')
  return `/login?redirect-to=${encodeURIComponent(pathAndQuery)}`
}
