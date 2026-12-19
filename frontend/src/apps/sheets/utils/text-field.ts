const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function isTextField(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false
  if ('isContentEditable' in el && el.isContentEditable) return true
  return 'tagName' in el && typeof el.tagName === 'string' && FIELD_TAGS.has(el.tagName)
}
