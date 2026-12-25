const handled = new WeakSet<object>()

export function handleLoadFailure(error: unknown): void {
  if (typeof error === 'object' && error !== null) handled.add(error)
}

export function isHandledLoadFailure(error: unknown): boolean {
  return typeof error === 'object' && error !== null && handled.has(error)
}
