import type { Realtime } from '@/platform/realtime'
import type { Operation } from '@/platform/transport'

type Invalidate = (matches: (reference: Operation) => boolean) => void

const DRIVE_CHANGE_WINDOW_MS = 400

export function subscribeDriveChanges(
  realtime: Pick<Realtime, 'subscribe'>,
  invalidate: Invalidate,
): void {
  const isDriveRead = (reference: Operation) => reference.owner === 'drive'
  const isDriveView = (reference: Operation) =>
    isDriveRead(reference) && reference.id === 'view_list'
  let pending: ReturnType<typeof setTimeout> | undefined
  let everything = false
  const changed = (all: boolean) => {
    everything ||= all
    pending ??= setTimeout(() => {
      const matches = everything ? isDriveRead : isDriveView
      pending = undefined
      everything = false
      invalidate(matches)
    }, DRIVE_CHANGE_WINDOW_MS)
  }
  realtime.subscribe('drive:changed', () => changed(true))
  realtime.subscribe('drive:recent', () => changed(false))
}
