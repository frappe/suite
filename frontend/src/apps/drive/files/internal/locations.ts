import { api, useQuery } from '@/api'
import { bootRoots } from '@/apps/drive/client/roots'
import type { DriveBreadcrumb, DriveNode, DriveRoots } from '@/apps/drive/client/types'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { useWorkspace } from '@/platform/workspace'

export type FilesLocation = 'personal' | 'organization' | 'shared'

export const LOCATION_LABELS: Record<FilesLocation, string> = {
  personal: 'My files',
  organization: 'Organization files',
  shared: 'Shared with me',
}

export function locationLabel(location: FilesLocation): string {
  const name = location === 'organization' ? useWorkspace().workspaceName.value : ''
  return name ? __('{0} files', [name]) : LOCATION_LABELS[location]
}

export function rootPath(node: string, discovered: DriveRoots | null | undefined): string | null {
  if (node === discovered?.personal?.node) return '/drive'
  if (node === discovered?.organization?.node) return '/drive/organization'
  return null
}

export function locationTitle(
  node: Pick<DriveBreadcrumb, 'name' | 'title'>,
  discovered: DriveRoots | null | undefined,
): string {
  if (discovered && node.name === discovered.personal?.node) return LOCATION_LABELS.personal
  if (discovered?.organization && node.name === discovered.organization.node)
    return locationLabel('organization')
  return node.title
}

export function locationOf(
  folder: Pick<DriveNode, 'root'>,
  discovered: DriveRoots | null | undefined,
): FilesLocation {
  if (discovered && folder.root === discovered.personal?.node) return 'personal'
  if (discovered?.organization && folder.root === discovered.organization.node)
    return 'organization'
  return 'shared'
}
export function openedFromLink(
  folder: Pick<DriveNode, 'root' | 'access'>,
  discovered: DriveRoots | null | undefined,
): boolean {
  return (
    locationOf(folder, discovered) === 'shared' &&
    !!folder.access?.via_link &&
    folder.access.own_role === 0
  )
}

interface TrashLocationResult {
  path: string
  query: Record<string, string>
}

export function trashLocation(
  node: Pick<DriveNode, 'root'>,
  discovered: DriveRoots | null | undefined,
): TrashLocationResult {
  const organization = discovered?.organization?.node
  return {
    path: '/drive/trash',
    query: organization && node.root === organization ? { root: 'organization' } : {},
  }
}

export function useRoots(): () => DriveRoots | null {
  const session = useSession()
  const discovered = useQuery(api.drive.roots.list, () =>
    session.status.value === 'authenticated' ? {} : false,
  )
  const booted = bootRoots()
  return () => discovered.data ?? booted
}

export function useLocationTitle(): (node: Pick<DriveBreadcrumb, 'name' | 'title'>) => string {
  const roots = useRoots()
  return (node) => locationTitle(node, roots())
}
