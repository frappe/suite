import type { RootUsage } from '@/apps/drive/client/roots'
import { formatBytes } from '@/apps/drive/files/internal/format'
import { translate as __ } from '@/platform/translation'

export type StorageLevel = 'ok' | 'near' | 'full'

export interface StorageMeter {
  label: string
  usage: string
  percent: number | null
  level: StorageLevel
}

const NEAR_FULL = 0.9

export function storageMeter(
  usage: Pick<RootUsage, 'used_bytes' | 'effective_quota'>,
): StorageMeter {
  const used = formatBytes(usage.used_bytes)
  if (usage.effective_quota <= 0) {
    const label = __('{0} used', [used])
    return { label, usage: label, percent: null, level: 'ok' }
  }

  const share = usage.used_bytes / usage.effective_quota
  const percent = usage.used_bytes > 0 ? Math.min(100, Math.max(1, share * 100)) : 0
  const level: StorageLevel = share >= 1 ? 'full' : share >= NEAR_FULL ? 'near' : 'ok'
  const figures = __('{0} of {1} used', [used, formatBytes(usage.effective_quota)])
  const label = { ok: figures, near: __('Almost full'), full: __('Storage full') }[level]
  return { label, usage: figures, percent, level }
}
