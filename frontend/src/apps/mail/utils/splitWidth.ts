const KEY = 'mail-split-list-width'

const floors = (wide: boolean) => ({ list: wide ? 320 : 256, pane: wide ? 480 : 400 })

export const clampListWidth = (width: number, rowWidth: number, wide: boolean): number => {
  const { list, pane } = floors(wide)
  return Math.round(Math.min(Math.max(width, list), Math.max(list, rowWidth - pane)))
}

export const readListWidth = (): number | undefined => {
  try {
    const width = Number(localStorage.getItem(KEY))
    return width > 0 ? width : undefined
  } catch {
    return undefined
  }
}

export const writeListWidth = (width?: number) => {
  try {
    if (width) localStorage.setItem(KEY, String(width))
    else localStorage.removeItem(KEY)
  } catch {}
}
