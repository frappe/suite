import { until } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import type { CollabRoom, RestoreResult, RoomStatus } from '@/platform/collab'

import { HOLD_UP_MS } from './timeout'

export function stateWithUploads(state: RoomStatus['saveState'], uploading: number) {
  return state === 'clean' && uploading ? 'saving' : state
}

export function withUploads(room: CollabRoom, uploading: Readonly<Ref<number>>) {
  return {
    doc: room.doc,
    lineage: room.lineage,
    get status() {
      return { ...room.status, saveState: stateWithUploads(room.status.saveState, uploading.value) }
    },
    onChange(listener: () => void) {
      const stopRoom = room.onChange(listener)
      const stopUploads = watch(uploading, listener, { flush: 'sync' })
      return () => {
        stopUploads()
        stopRoom()
      }
    },
    async flush() {
      await until(uploading).toBe(0, { timeout: HOLD_UP_MS })
      await room.flush()
    },
    isCommitted: (items: Parameters<CollabRoom['isCommitted']>[0]) => room.isCommitted(items),
    restoreVersion: (version: number, edit: () => void) =>
      restoreWithoutUploads(room, uploading, version, edit),
  }
}

async function restoreWithoutUploads(
  room: CollabRoom,
  uploading: Readonly<Ref<number>>,
  version: number,
  edit: () => void,
): Promise<RestoreResult> {
  if (uploading.value) {
    return { outcome: 'unsent' }
  }

  let isHeld = false
  const result = await room.restoreVersion(version, () => {
    isHeld = uploading.value > 0
    if (!isHeld) {
      edit()
    }
  })

  if (isHeld) {
    return { outcome: 'unsent' }
  }

  return result
}
