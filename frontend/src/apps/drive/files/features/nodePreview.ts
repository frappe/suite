import { computed, reactive, ref, type ComputedRef } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'

export type PreviewNode = Pick<DriveNode, 'name' | 'preview'>

export interface PreviewMemory {
  loaded: Map<string, string>
  failed: Set<string>
  retried: Set<string>
}

export function createPreviewMemory(): PreviewMemory {
  return { loaded: reactive(new Map()), failed: reactive(new Set()), retried: new Set() }
}

const sharedMemory = createPreviewMemory()

export interface NodePreview {
  url: ComputedRef<string | undefined>
  shown: ComputedRef<boolean>
  loaded(): void
  failed(): boolean
}

export function useNodePreview(
  node: () => PreviewNode,
  memory: PreviewMemory = sharedMemory,
): NodePreview {
  const painted = ref(false)
  const url = computed(() => {
    const candidate = node().preview?.url
    return candidate && !memory.failed.has(candidate) ? candidate : undefined
  })
  const shown = computed(() => {
    const current = url.value
    return current !== undefined && (painted.value || memory.loaded.get(node().name) === current)
  })
  return {
    url,
    shown,
    loaded() {
      const { name } = node()
      if (url.value) memory.loaded.set(name, url.value)
      memory.retried.delete(name)
      painted.value = true
    },
    failed() {
      const { name, preview } = node()
      if (preview?.url) memory.failed.add(preview.url)
      painted.value = false
      memory.loaded.delete(name)
      if (memory.retried.has(name)) return false
      memory.retried.add(name)
      return true
    },
  }
}
