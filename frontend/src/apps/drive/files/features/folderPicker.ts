import { api, client } from '@/api'
import type { NodeMovePreviewOutput } from '@/apps/drive/client/generated'
import { groupName, principalKind } from '@/apps/drive/client/grants'
import { DRIVE_ROLES, type DriveNode, type DriveRoots } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

import { organizationLabel } from './share/shareModel'

export type PickerMode = 'move' | 'copy' | 'restore'

/**
 * @param roots The person's discovered roots, or nothing while discovery is pending.
 * @returns Whether the folder picker has a root to show; unknown roots count as yes.
 */
export function hasFolderToPick(roots: DriveRoots | null | undefined): boolean {
  return !roots || !!(roots.personal || roots.organization)
}

export type PickedItem = Pick<DriveNode, 'name' | 'parent_node' | 'root'>

export type Destination =
  { status: 'unknown' } | { status: 'allowed' } | { status: 'refused'; reason: string }

export function itemsRoot(
  items: readonly PickedItem[],
  roots: DriveRoots,
): keyof DriveRoots | null {
  const root = items[0]?.root
  if (!root || items.some((item) => item.root !== root)) return null
  if (roots.personal?.node === root) return 'personal'
  if (roots.organization?.node === root) return 'organization'
  return null
}

export function startingFolder(items: readonly PickedItem[], current?: string): string | null {
  const parent = items[0]?.parent_node
  if (parent && items.every((item) => item.parent_node === parent)) return parent
  return current ?? null
}

export function canOpenFolder(
  mode: PickerMode,
  items: readonly PickedItem[],
  folder: string,
): boolean {
  return mode !== 'move' || !items.some((item) => item.name === folder)
}

export function destination(
  mode: PickerMode,
  items: readonly PickedItem[],
  folder: string,
  role: number | undefined,
): Destination {
  if (role === undefined) return { status: 'unknown' }
  if (role < DRIVE_ROLES.upload)
    return { status: 'refused', reason: 'You cannot add files to this folder.' }
  if (mode === 'move' && items.length && items.every((item) => item.parent_node === folder)) {
    const reason =
      items.length === 1
        ? 'The item is already in this folder.'
        : 'The items are already in this folder.'
    return { status: 'refused', reason }
  }
  return { status: 'allowed' }
}

export interface MoveAccessGain {
  principal: string
  label: string
  role: number
  person?: NodeMovePreviewOutput['gains'][number]['person']
}

export interface MoveAccessChange {
  gains: MoveAccessGain[]
  ownRoleAfter: number | null
}

function moveAccessChange(
  previews: readonly NodeMovePreviewOutput[],
  workspace: string,
): MoveAccessChange | null {
  const gains = new Map<string, MoveAccessGain>()
  for (const { principal, role, person } of previews.flatMap((preview) => preview.gains)) {
    const known = gains.get(principal)
    if (known && known.role >= role) continue
    gains.set(principal, {
      principal,
      role,
      person,
      label: person?.full_name ?? gainLabel(principal, workspace),
    })
  }
  const dropped = previews.filter((preview) => preview.role_after < preview.role_now)
  const ownRoleAfter = dropped.length
    ? Math.min(...dropped.map((preview) => preview.role_after))
    : null
  if (!gains.size && ownRoleAfter === null) return null
  return { gains: [...gains.values()].sort((a, b) => b.role - a.role), ownRoleAfter }
}

export async function previewMoveAccess(
  items: readonly Pick<DriveNode, 'name'>[],
  folder: string,
  workspace: string,
): Promise<MoveAccessChange | null> {
  const previews = await Promise.all(
    items.map((item) =>
      client.query(api.drive.nodes.previewMove, { node: item.name, parent_node: folder }),
    ),
  )
  return moveAccessChange(previews, workspace)
}

function gainLabel(principal: string, workspace: string): string {
  switch (principalKind(principal)) {
    case 'group':
      return __('People in {0}', [groupName(principal)])
    case 'general':
      return __(organizationLabel(workspace))
    case 'public':
      return __('Public on the web')
    case 'link':
      return __('Anyone with a share link')
    case 'user':
      return principal
  }
}
