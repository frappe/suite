import { readonly, ref } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'

import { uploadQueue, uploadTargetOf, type UploadTarget } from './queue'
import { captureDrop, dragHasFiles, type UploadSelection } from './sources'

export interface DropZone {
  key: string
  label: string
  target: UploadTarget
}

export interface DropHandlers {
  onDragover(event: DragEvent): void
  onDragleave(event: DragEvent): void
  onDrop(event: DragEvent): void
}

export function useUploadDrop(
  upload: (selection: UploadSelection, target: UploadTarget) => unknown,
) {
  const over = ref<DropZone | null>(null)

  function zone(resolve: () => DropZone | null): DropHandlers {
    return {
      onDragover(event) {
        if (!dragHasFiles(event)) return
        event.stopPropagation()
        event.preventDefault()
        const found = resolve()
        if (event.dataTransfer) event.dataTransfer.dropEffect = found ? 'copy' : 'none'
        if (over.value?.key !== found?.key) over.value = found
      },
      onDragleave(event) {
        const left = event.currentTarget instanceof Node ? event.currentTarget : null
        const entered = event.relatedTarget instanceof Node ? event.relatedTarget : null
        if (left && entered && left.contains(entered)) return
        const found = resolve()
        if (over.value && over.value.key === found?.key) over.value = null
      },
      onDrop(event) {
        if (!dragHasFiles(event)) return
        event.stopPropagation()
        event.preventDefault()
        over.value = null
        const found = resolve()
        if (!found || !event.dataTransfer) return
        const captured = captureDrop(event.dataTransfer)
        if (!captured.hasFiles) return
        const reading = captured.folders.length
          ? uploadQueue().readFolders(captured, found.target)
          : captured.read()
        void reading.then((selection) => selection && upload(selection, found.target))
      },
    }
  }

  return { over: readonly(over), zone }
}

export type UploadDrop = ReturnType<typeof useUploadDrop>

export function rowDropHandlers(
  drop: UploadDrop,
  row: Pick<DriveNode, 'name' | 'title' | 'root' | 'kind' | 'state' | 'access'>,
): DropHandlers | null {
  if (row.kind !== 'folder') return null
  const target = uploadTargetOf(row)
  const zone: DropZone | null = target && { key: row.name, label: row.title, target }
  return drop.zone(() => zone)
}
