import { translate as __ } from '@/platform/translation'

export function formatStorage(bytes: number): string {
  if (bytes < 1_000_000_000) return __('{0} MB', [Math.round(bytes / 1_000_000).toLocaleString()])
  return __('{0} GB', [
    (bytes / 1_000_000_000).toLocaleString(undefined, { maximumFractionDigits: 2 }),
  ])
}

type UserStorage = { drive_bytes: number; mail_bytes: number | null; cap_bytes: number | null }

export function storageUsed(user: UserStorage): number {
  return user.drive_bytes + (user.mail_bytes ?? 0)
}

export function storageLimit(user: UserStorage): string {
  return user.cap_bytes === null ? __('No limit') : formatStorage(user.cap_bytes)
}
