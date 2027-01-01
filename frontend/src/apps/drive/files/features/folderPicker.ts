import { api, client } from '@/api'
import type { NodeMovePreviewOutput } from '@/apps/drive/client/generated'
import { groupName, principalKind } from '@/apps/drive/client/grants'
import { DRIVE_ROLES, type DriveNode, type DriveRoots } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'
import { isRefusal } from '@/platform/transport'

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

type AccessChange = NodeMovePreviewOutput['gains'][number]

export interface RoleAfterMove {
  kind: 'role'
  role: number
  lasts: 'longer' | 'shorter' | null
}

export interface MoveAccessRow {
  principal: string
  label: string
  access: RoleAfterMove | { kind: 'varies'; by: 'item' | 'link' }
  person?: AccessChange['person']
}

export interface MoveAccessChange {
  rows: MoveAccessRow[]
  own: RoleAfterMove | null
  newOwner: NodeMovePreviewOutput['new_owner']
  changesClosedItems: boolean
}

export interface MovePreview {
  change: MoveAccessChange | null
  undoable: boolean
}

function moveAccessChange(
  previews: readonly NodeMovePreviewOutput[],
  workspace: string,
): MoveAccessChange | null {
  const rows = accessRows(previews, workspace)
  const own = ownChange(previews.map((preview) => preview.mover))
  const newOwner = previews.find((preview) => preview.new_owner)?.new_owner ?? null
  const changesClosedItems = previews.some((preview) => preview.changes_closed_items)
  if (!rows.length && !own && !newOwner && !changesClosedItems) return null
  return { rows, own, newOwner, changesClosedItems }
}

function accessRows(
  previews: readonly NodeMovePreviewOutput[],
  workspace: string,
): MoveAccessRow[] {
  const gains = mostChanged(
    previews.flatMap((preview) => preview.gains),
    (role, known) => role > known,
  )
  const losses = mostChanged(
    previews.flatMap((preview) => preview.losses),
    (role, known) => role < known,
  )
  const onlyLosses = [...losses.values()].filter(({ principal }) => !gains.has(principal))
  return [...gains.values(), ...onlyLosses].map((change) => ({
    principal: change.principal,
    label: change.person?.full_name ?? principalName(change.principal, workspace),
    access:
      gains.has(change.principal) && losses.has(change.principal)
        ? mixedAccess(change.principal, previews)
        : roleAfterMove(change, losses.has(change.principal)),
    person: change.person,
  }))
}

function mostChanged(
  changes: readonly AccessChange[],
  outranks: (role: number, known: number) => boolean,
): Map<string, AccessChange> {
  const most = new Map<string, AccessChange>()
  for (const change of changes) {
    const known = most.get(change.principal)
    if (!known || outranks(change.role_after, known.role_after)) most.set(change.principal, change)
  }
  return new Map([...most].sort(([, a], [, b]) => b.role_after - a.role_after))
}

function mixedAccess(
  principal: string,
  previews: readonly NodeMovePreviewOutput[],
): MoveAccessRow['access'] {
  const rolesByItem = previews
    .map(({ gains, losses }) =>
      [...gains, ...losses]
        .filter((change) => change.principal === principal)
        .map((change) => change.role_after),
    )
    .filter((roles) => roles.length > 0)
  const roles = new Set(rolesByItem.flat())
  if (roles.size === 1) return { kind: 'role', role: Math.max(...roles), lasts: null }
  const differs = rolesByItem.some((held) => new Set(held).size !== roles.size)
  return { kind: 'varies', by: differs ? 'item' : 'link' }
}

function roleAfterMove(
  { role_before, role_after }: Pick<AccessChange, 'role_before' | 'role_after'>,
  loses: boolean,
): RoleAfterMove {
  const lasts = role_after !== role_before ? null : loses ? 'shorter' : 'longer'
  return { kind: 'role', role: role_after, lasts }
}

function ownChange(movers: readonly NodeMovePreviewOutput['mover'][]): MoveAccessChange['own'] {
  const lost = movers.filter((mover) => mover.loses).sort((a, b) => a.role_after - b.role_after)
  const gained = movers.filter((mover) => mover.gains).sort((a, b) => b.role_after - a.role_after)
  const shown = lost[0] ?? gained[0]
  return shown ? roleAfterMove(shown, shown.loses) : null
}

/**
 * Refused items are left out, because the move itself reports them.
 * @returns What the move changes, and whether it can be undone.
 * @throws When every item is refused, or a check fails for another reason.
 */
export async function previewMoveAccess(
  items: readonly Pick<DriveNode, 'name'>[],
  folder: string,
  workspace: string,
): Promise<MovePreview> {
  const checks = await Promise.allSettled(
    items.map((item) =>
      client.query(api.drive.nodes.previewMove, { node: item.name, parent_node: folder }),
    ),
  )
  const previews = checks.flatMap((check) => (check.status === 'fulfilled' ? [check.value] : []))
  const failures = checks.flatMap((check) => (check.status === 'rejected' ? [check.reason] : []))
  const failure = previews.length ? failures.find((cause) => !isRefusal(cause)) : failures[0]
  if (failure) throw failure
  return {
    change: moveAccessChange(previews, workspace),
    undoable: previews.every((preview) => preview.can_move_back),
  }
}

function principalName(principal: string, workspace: string): string {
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
