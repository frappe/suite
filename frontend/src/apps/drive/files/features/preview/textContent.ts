export const TEXT_PREVIEW_LIMIT = 2 * 1024 * 1024

export type TextContent =
  | { status: 'ready'; text: string }
  | { status: 'too-large' }
  | { status: 'unreadable' }
  | { status: 'failed' }

export async function loadTextContent(
  url: string,
  size: number,
  signal?: AbortSignal,
): Promise<TextContent> {
  if (size > TEXT_PREVIEW_LIMIT) return { status: 'too-large' }
  if (size === 0) return { status: 'ready', text: '' }
  let bytes: ArrayBuffer
  try {
    const response = await fetch(url, { credentials: 'same-origin', signal })
    if (!response.ok) return { status: 'failed' }
    bytes = await response.arrayBuffer()
  } catch (error) {
    if (signal?.aborted) throw error
    return { status: 'failed' }
  }
  if (bytes.byteLength > TEXT_PREVIEW_LIMIT) return { status: 'too-large' }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return text.includes('\0') ? { status: 'unreadable' } : { status: 'ready', text }
  } catch {
    return { status: 'unreadable' }
  }
}
