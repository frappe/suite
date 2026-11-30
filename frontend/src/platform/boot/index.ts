export function readMaxFileSize(): number | null {
  if (typeof window === 'undefined') return null
  const size = window.max_file_size
  return typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? size : null
}
