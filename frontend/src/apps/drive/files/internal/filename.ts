export function titleExtension(title: string): string | null {
  const dot = title.lastIndexOf('.')
  const extension = title.slice(dot + 1)
  if (dot < 1 || extension.length < 1 || extension.length > 10 || /\s/.test(extension)) return null
  return extension
}

export function selectStem(input: HTMLInputElement): void {
  const extension = titleExtension(input.value)
  input.setSelectionRange(
    0,
    extension === null ? input.value.length : input.value.length - extension.length - 1,
  )
}

export function attachmentName(disposition: string | null): string | null {
  if (!disposition) return null
  const params = splitParameters(disposition)
  let plain: string | null = null
  for (const part of params) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const key = part.slice(0, eq).trim().toLowerCase()
    const raw = part.slice(eq + 1).trim()
    if (key === 'filename*') {
      const encoded = /^utf-8'[^']*'([^;\s]+)$/i.exec(raw)?.[1]
      if (encoded) {
        try {
          return decodeURIComponent(encoded)
        } catch {}
      }
    } else if (key === 'filename' && plain === null) {
      const value = unquote(raw)
      if (value) plain = value
    }
  }
  return plain
}

function splitParameters(header: string): string[] {
  const parts: string[] = []
  let start = 0
  let quoted = false
  let escaped = false
  for (let index = 0; index < header.length; index += 1) {
    const char = header[index]
    if (escaped) {
      escaped = false
      continue
    }
    if (quoted && char === '\\') {
      escaped = true
    } else if (char === '"') {
      quoted = !quoted
    } else if (char === ';' && !quoted) {
      parts.push(header.slice(start, index))
      start = index + 1
    }
  }
  parts.push(header.slice(start))
  return parts
}

function unquote(value: string): string {
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2)
    return value.slice(1, -1).replace(/\\(.)/g, '$1')
  return value
}
