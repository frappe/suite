import type { RootUsage } from '@/apps/drive/client/roots'
import { formatBytes } from '@/apps/drive/files/internal/format'
import { translate as __ } from '@/platform/translation'

export type StorageLevel = 'ok' | 'near' | 'full'

export interface StorageMeter {
  label: string
  percent: number | null
  level: StorageLevel
}

const NEAR_FULL = 0.9
const NBSP = '\u00a0'

export function storageMeter(
  usage: Pick<RootUsage, 'used_bytes' | 'effective_quota'>,
): StorageMeter {
  const used = formatBytes(usage.used_bytes)
  if (usage.effective_quota <= 0) {
    const label = __('{0} used', [used])
    return { label, percent: null, level: 'ok' }
  }

  const share = usage.used_bytes / usage.effective_quota
  const percent = usage.used_bytes > 0 ? Math.min(100, Math.max(1, share * 100)) : 0
  const level: StorageLevel = share >= 1 ? 'full' : share >= NEAR_FULL ? 'near' : 'ok'
  const quota = formatBytes(usage.effective_quota)
  const figures = __('{0} of {1}', [withoutSharedUnit(used, quota), quota]).replaceAll(' ', NBSP)
  const label = {
    ok: __('{0} of {1} used', [used, quota]),
    near: __('Storage almost full · {0}', [figures]),
    full: __('Storage full · {0}', [figures]),
  }[level]
  return { label, percent, level }
}

function withoutSharedUnit(used: string, quota: string): string {
  const [figure = used, unit] = used.split(' ')
  return unit === quota.split(' ')[1] ? figure : used
}
