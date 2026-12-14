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
  const encoded = /filename\*\s*=\s*UTF-8''([^;\s]+)/i.exec(disposition)?.[1]
  if (encoded) {
    try {
      return decodeURIComponent(encoded)
    } catch {}
  }
  const plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/i.exec(disposition)
  const name = plain?.[1]?.replace(/\\(.)/g, '$1') ?? plain?.[2]
  return name || null
}
