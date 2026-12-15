import { until } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import type { CollabRoom, RoomStatus } from '@/platform/collab'

import { HOLD_UP_MS } from './timeout'

export function stateWithUploads(state: RoomStatus['saveState'], uploading: number) {
  return state === 'clean' && uploading ? 'saving' : state
}

export function withUploads(room: CollabRoom, uploading: Readonly<Ref<number>>) {
  return {
    get status() {
      return { ...room.status, saveState: stateWithUploads(room.status.saveState, uploading.value) }
    },
    onChange(listener: () => void) {
      const stopRoom = room.onChange(listener)
      const stopUploads = watch(uploading, listener, { flush: 'sync' })
      return () => {
        stopUploads()
        return stopRoom()
      }
    },
    async flush() {
      await until(uploading).toBe(0, { timeout: HOLD_UP_MS })
      await room.flush()
    },
  }
}
