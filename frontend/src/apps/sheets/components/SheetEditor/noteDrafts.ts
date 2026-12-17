export function createNoteDrafts() {
  const kept = new Map<string, string>()
  const key = (sheet: string, id: string) => `${sheet}!${id}`
  return {
    take: (sheet: string, id: string) => kept.get(key(sheet, id)) ?? '',
    keep(sheet: string, id: string, text: string) {
      if (text.trim()) kept.set(key(sheet, id), text)
      else kept.delete(key(sheet, id))
    },
  }
}
