import { until } from '@vueuse/core'
import { watch, type Ref } from 'vue'

import type { CollabRoom, RoomStatus } from '@/platform/collab'

import { HOLD_UP_MS } from './timeout'

export type SavingRoom = Pick<CollabRoom, 'flush' | 'onChange'> & {
  readonly status: Pick<RoomStatus, 'saveState' | 'blockReason' | 'pauseReason'>
}

export function stateWithUploads(state: RoomStatus['saveState'], uploading: number) {
  return state === 'clean' && uploading ? 'saving' : state
}

function statusWithUploads(room: SavingRoom, uploading: Readonly<Ref<number>>) {
  return {
    get saveState() {
      return stateWithUploads(room.status.saveState, uploading.value)
    },
    get blockReason() {
      return room.status.blockReason
    },
    get pauseReason() {
      return room.status.pauseReason
    },
  }
}

export function withUploads(room: SavingRoom, uploading: Readonly<Ref<number>>): SavingRoom {
  return {
    status: statusWithUploads(room, uploading),
    onChange(listener) {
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
