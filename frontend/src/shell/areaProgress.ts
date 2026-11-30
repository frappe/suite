import { inject, type InjectionKey } from 'vue'

import { translate as __ } from '@/platform/translation'

export interface AreaProgress {
  fraction: number | null
  tone: 'running' | 'paused' | 'done'
  attention: boolean
}

export interface AreaProgressSource {
  progress(area: string): AreaProgress | null
  open(area: string): void
}

export const AREA_PROGRESS_KEY: InjectionKey<AreaProgressSource> = Symbol('suite:area-progress')

export function useAreaProgress(): AreaProgressSource | null {
  return inject(AREA_PROGRESS_KEY, null)
}

export function progressState(progress: AreaProgress | null): string {
  if (!progress) return ''
  if (progress.attention) return __('Needs attention')
  if (progress.tone === 'paused') return __('Paused')
  if (progress.tone === 'done') return __('Done')
  return progress.fraction == null ? '' : __('In progress')
}

export function progressDetail(progress: AreaProgress | null): string | undefined {
  if (!progress) return undefined
  if (progress.tone === 'running' && !progress.attention && progress.fraction != null) {
    return __('{0}% done', [Math.round(progress.fraction * 100)])
  }
  return progressState(progress) || undefined
}
