import { dialog } from 'frappe-ui'
import { onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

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

function confirmLeave(): Promise<boolean> {
  return new Promise((resolve) => {
    dialog.confirm({
      title: __('Leave this spreadsheet?'),
      message: __('Your latest changes are kept as a recovery copy. Leave this spreadsheet?'),
      confirmLabel: __('Leave'),
      cancelLabel: __('Stay'),
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    })
  })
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
