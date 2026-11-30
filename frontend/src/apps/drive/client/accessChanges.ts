type Listener = () => void

const listeners = new Map<string, Set<Listener>>()

export function onAccessChange(node: string, listener: Listener): () => void {
  const set = listeners.get(node) ?? new Set<Listener>()
  set.add(listener)
  listeners.set(node, set)
  return () => {
    set.delete(listener)
    if (!set.size) listeners.delete(node)
  }
}

export function announceAccessChange(node: string): void {
  for (const listener of [...(listeners.get(node) ?? [])]) listener()
}
