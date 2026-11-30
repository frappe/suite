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
