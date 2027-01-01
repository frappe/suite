import {
  dialog,
  toast as frappeToast,
  FrappeUIProvider,
  type PromptField as FrappePromptField,
  type ImperativeDialogAction,
} from 'frappe-ui'
import { defineComponent, h } from 'vue'

import { translate as __ } from '@/platform/translation'
import {
  isTransientStatus,
  MIN_SERVER_ERROR_STATUS,
  type PlatformError,
} from '@/platform/transport'

export { default as ContextMenu } from './ContextMenu.vue'
export { default as Dropdown } from './Dropdown.vue'

export interface ConfirmOptions {
  title: string
  message?: string
  confirmLabel?: string
  cancelLabel?: string
  destructive?: boolean
  caution?: boolean
  insteadOfCancel?: { label: string; onClick: () => void }
  dismissible?: boolean
}

export type PromptField = FrappePromptField

export interface PromptOptions extends ConfirmOptions {
  fields: PromptField[]
}

export const FeedbackProvider = defineComponent({
  name: 'FeedbackProvider',
  setup(_props, { slots }) {
    return () => h(FrappeUIProvider, null, { default: () => slots.default?.() })
  },
})

export const toast = frappeToast

/**
 * Copies a link to the clipboard, made absolute against this site, and says whether it worked.
 * @param url the link, absolute or a path on this site
 */
export async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(new URL(url, window.location.origin).href)
  } catch {
    toast.error(__('Could not copy the link'))
    return
  }
  toast.success(__('Link copied'))
}
export type { ToastId } from 'frappe-ui'

type FocusableAction = ImperativeDialogAction & { autofocus?: boolean }

export function confirm(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: boolean) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    const destructive = options.destructive === true
    const caution = !destructive && options.caution === true
    const actions: FocusableAction[] = [
      {
        label: options.insteadOfCancel?.label ?? options.cancelLabel ?? __('Cancel'),
        variant: caution ? 'ghost' : 'outline',
        autofocus: destructive || caution,
        onClick: () => {
          options.insteadOfCancel?.onClick()
          finish(false)
        },
      },
      {
        label: options.confirmLabel ?? (destructive ? __('Delete') : __('Confirm')),
        variant: caution ? 'subtle' : 'solid',
        theme: destructive ? 'red' : undefined,
        autofocus: !destructive && !caution,
        onClick: () => finish(true),
      },
    ]
    const open = destructive ? dialog.danger : dialog.confirm
    open({
      title: options.title,
      message: options.message,
      dismissible: options.dismissible,
      ...(caution && { theme: 'amber' }),
      actions,
      onCancel: () => finish(false),
    })
  })
}

export function prompt(options: PromptOptions): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: Record<string, unknown> | null) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    dialog.prompt({
      title: options.title,
      message: options.message,
      confirmLabel: options.confirmLabel,
      cancelLabel: options.cancelLabel,
      dismissible: options.dismissible,
      fields: options.fields,
      onConfirm: ({ values }) => finish(values),
      onCancel: () => finish(null),
    })
  })
}

export interface ChallengeTarget {
  onChallenge(
    type: string,
    handler: (error: PlatformError, retry: () => Promise<unknown>) => Promise<unknown>,
  ): () => void
}

export interface ChallengePrompt {
  title: string
  message?: (error: PlatformError) => string
  fields: PromptField[]
  resolve(values: Record<string, unknown>, error: PlatformError): void | Promise<void>
}

export function hostChallenge(
  state: ChallengeTarget,
  type: string,
  challenge: ChallengePrompt,
): () => void {
  return state.onChallenge(type, async (error, retry) => {
    const values = await prompt({
      title: challenge.title,
      message: challenge.message?.(error),
      fields: challenge.fields,
      confirmLabel: 'Continue',
    })
    if (!values) return
    await challenge.resolve(values, error)
    return retry()
  })
}

const reportedErrors = new WeakSet<Error | PlatformError>()

export function reportMutationError(error: Error | PlatformError): void {
  if (('name' in error && error.name === 'AbortError') || reportedErrors.has(error)) return
  reportedErrors.add(error)
  frappeToast.error(failureText(error))
}

export function failureLine(error: Error | PlatformError | null): string | undefined {
  if (!error) {
    return undefined
  }

  return failureText(error)
}

export function failureText(error: Error | PlatformError): string {
  const status = 'status' in error && typeof error.status === 'number' ? error.status : null
  if (status === null) {
    return error instanceof Error && error.name === 'Error' && error.message
      ? error.message
      : __('Could not complete the request. Try again.')
  }
  if (status === 0) return __("Couldn't reach the server. Check your connection and try again.")
  if (isTransientStatus(status)) return __('The server is busy. Try again in a moment.')
  if (status >= MIN_SERVER_ERROR_STATUS)
    return __('The server had a problem. Try again in a moment.')
  return serverWords(error) || __('Could not complete the request. Try again.')
}

/**
 * What the server said when it turned a request down, to show the person in its own words, or
 * `fallback` when it said nothing: no network, a cancelled request, or a failure of its own.
 * @param error what the request failed with
 * @param fallback the caller's own words for the failure
 */
export function refusalText(error: unknown, fallback: string): string {
  return (error instanceof Error && serverWords(error)) || fallback
}

function serverWords(error: Error | PlatformError): string {
  const details =
    'details' in error && error.details && typeof error.details === 'object' ? error.details : error
  return 'fromServer' in details && details.fromServer === true ? error.message : ''
}
