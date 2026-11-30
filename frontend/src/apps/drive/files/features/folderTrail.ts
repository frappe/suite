import type { DriveBreadcrumb } from '@/apps/drive/client/types'

export type FolderTrail = readonly Pick<DriveBreadcrumb, 'name' | 'title'>[]

export interface KnownTrail {
  loaded: FolderTrail | null
  shown: FolderTrail | null
  opened: FolderTrail | null
  title: string | null
}

export function folderTrail(target: string, known: KnownTrail): FolderTrail | null {
  const { loaded, shown, opened, title } = known
  if (loaded) return loaded
  const index = shown?.findIndex((crumb) => crumb.name === target) ?? -1
  if (shown && index >= 0) return shown.slice(0, index + 1)
  if (opened?.at(-1)?.name === target) return opened
  if (title) return [{ name: target, title }]
  return null
}
