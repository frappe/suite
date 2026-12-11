export function fitGroups(
  widths: readonly number[],
  room: number,
  more: number,
  gap: number,
): number {
  const all = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(widths.length - 1, 0)
  if (all <= room) return widths.length
  let used = more
  let count = 0
  for (const width of widths) {
    const next = used + gap + width
    if (next > room) break
    used = next
    count++
  }
  return count
}
