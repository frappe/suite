import { onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'

export type DocumentSaveState = 'clean' | 'saving' | 'unsaved' | 'failed'

export interface LeaveGuardOptions {
  state: () => DocumentSaveState
  flush: () => Promise<void>
  retainRecovery: () => unknown
  confirmLeave?: () => boolean
}

export async function resolveDocumentLeave(options: LeaveGuardOptions): Promise<boolean> {
  if (options.state() === 'clean') return true
  if (options.state() === 'saving') await options.flush()
  if (options.state() === 'clean') return true
  await options.retainRecovery()
  return (options.confirmLeave ?? defaultConfirmation)()
}

export function resolveDocumentUnload(
  options: Pick<LeaveGuardOptions, 'state' | 'retainRecovery'>,
  event: Event,
  focused = false,
): void {
  if (options.state() === 'clean') return

  if (!focused) event.preventDefault()
  void options.retainRecovery()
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

export function defaultConfirmation(): boolean {
  return window.confirm('Your latest changes are kept as a recovery copy. Leave this document?')
}
