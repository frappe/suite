import { toast } from 'frappe-ui'
import { onBeforeUnmount, onErrorCaptured, onMounted } from 'vue'

import { translate as __ } from '@/platform/translation'

const REASON_CHARS = 200
const FAILURE_TOAST = 'sheets-failure'

export function failureReason(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return text.trim().slice(0, REASON_CHARS) || __('Something went wrong')
}

export function showFailure(title: string, error: unknown, id?: string | number): void {
  toast.error(title, { ...(id != null && { id }), description: failureReason(error) })
}

type Outcome<T> = {
  failed: string
  done?: (result: T) => string | null
}

export async function withProgress<T>(
  working: string,
  run: () => Promise<T>,
  { failed, done }: Outcome<T>,
): Promise<T | undefined> {
  const id = toast.loading(working)
  try {
    const result = await run()
    const text = done?.(result)
    if (text) toast.success(text, { id })
    else toast.dismiss(id)
    return result
  } catch (error) {
    showFailure(failed, error, id)
    return undefined
  }
}

function holdPage(e: BeforeUnloadEvent) {
  e.preventDefault()
  e.returnValue = ''
}

let holds = 0

export async function holdingPage<T>(run: () => Promise<T>): Promise<T> {
  if (holds++ === 0) window.addEventListener('beforeunload', holdPage)
  try {
    return await run()
  } finally {
    if (--holds === 0) window.removeEventListener('beforeunload', holdPage)
  }
}

type SaveLook = {
  saveState: string | null
  banner: { text: string } | null
  isKeptOnDevice: boolean
}

export function unsavedReason({ saveState, banner, isKeptOnDevice }: SaveLook): string | null {
  if (saveState === 'failed') return banner?.text || __("Your changes weren't saved")
  if (banner && saveState !== 'clean' && !isKeptOnDevice) return banner.text
  return null
}

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

export function useFailureToasts(isQuiet: () => boolean): void {
  const show = (error: unknown) => {
    if (isQuiet() || isAbort(error)) return
    showFailure(__('Something went wrong'), error, FAILURE_TOAST)
  }
  const onRejection = (e: PromiseRejectionEvent) => show(e.reason)
  const onError = (e: ErrorEvent) => {
    if (e.error instanceof Error) show(e.error)
  }
  onErrorCaptured((error) => {
    show(error)
  })
  onMounted(() => {
    window.addEventListener('unhandledrejection', onRejection)
    window.addEventListener('error', onError)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('unhandledrejection', onRejection)
    window.removeEventListener('error', onError)
  })
}
