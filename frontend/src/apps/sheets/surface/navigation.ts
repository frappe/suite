import { onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

import { confirm } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

export type DocumentSaveState = 'clean' | 'saving' | 'unsaved' | 'failed'

interface LeaveGuardOptions {
  state: () => DocumentSaveState
  flush: () => Promise<void>
  retainRecovery: () => void | Promise<void>
}

export async function resolveDocumentLeave(options: LeaveGuardOptions): Promise<boolean> {
  if (options.state() === 'clean') return true
  if (options.state() === 'saving') await options.flush()
  if (options.state() === 'clean') return true
  await options.retainRecovery()
  return confirmLeave()
}

let pendingLeave: Promise<boolean> | null = null

function confirmLeave(): Promise<boolean> {
  pendingLeave ??= confirm({
    title: __('Leave this spreadsheet?'),
    message: __('Your latest changes are kept as a recovery copy.'),
    confirmLabel: __('Leave'),
    cancelLabel: __('Stay'),
  }).finally(() => {
    pendingLeave = null
  })
  return pendingLeave
}

export function useDocumentLeaveGuard(options: LeaveGuardOptions, focused = false): void {
  if (focused) {
    onBeforeUnmount(() => {
      if (options.state() !== 'clean') void options.retainRecovery()
    })
    return
  }

  const guard = () => resolveDocumentLeave(options)
  onBeforeRouteLeave(guard)
  onBeforeRouteUpdate((to, from) => (to.params.node === from.params.node ? true : guard()))
}
