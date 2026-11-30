import type { Plugin } from '@tiptap/pm/state'

export function stockPlugin(parent: (() => Plugin[]) | undefined) {
  const [plugin] = parent?.() ?? []
  if (!plugin) {
    throw new Error('The stock extension adds no plugin to wrap')
  }

  return plugin
}
