const lastShown = new Map<string, string>()

export function rememberShown(openedFrom: string, node: string): void {
  lastShown.set(openedFrom, node)
}

export function takeShown(openedFrom: string): string | null {
  const node = lastShown.get(openedFrom) ?? null
  lastShown.delete(openedFrom)
  return node
}
