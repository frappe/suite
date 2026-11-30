import { reportMutationError } from '@/platform/feedback'

export function reportSaveError(error: unknown): void {
  if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
    return
  reportMutationError(error instanceof Error ? error : new Error(String(error)))
}
