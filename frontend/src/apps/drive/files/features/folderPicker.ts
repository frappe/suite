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

export interface MoveAccessRow {
  principal: string
  label: string
  role: number
  sameRole: boolean
  variesByItem: boolean
  person?: AccessChange['person']
}

export interface MoveAccessChange {
  gains: MoveAccessRow[]
  losses: MoveAccessRow[]
  own: { role: number; sameRole: boolean; loses: boolean } | null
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
  const varying = variesByItem(previews)
  const gains = accessRows(
    previews.flatMap((preview) => preview.gains),
    varying,
    workspace,
    (role, known) => role > known,
  )
  const losses = accessRows(
    previews.flatMap((preview) => preview.losses),
    varying,
    workspace,
    (role, known) => role < known,
  )
  const own = ownChange(previews.map((preview) => preview.mover))
  const newOwner = previews.find((preview) => preview.new_owner)?.new_owner ?? null
  const changesClosedItems = previews.some((preview) => preview.changes_closed_items)
  if (!gains.length && !losses.length && !own && !newOwner && !changesClosedItems) return null
  return { gains, losses, own, newOwner, changesClosedItems }
}

function variesByItem(previews: readonly NodeMovePreviewOutput[]): ReadonlySet<string> {
  const outcomes = new Map<string, Set<'gains' | 'loses' | 'both'>>()
  for (const { gains, losses } of previews) {
    const gaining = new Set(gains.map((row) => row.principal))
    const losing = new Set(losses.map((row) => row.principal))
    for (const principal of new Set([...gaining, ...losing])) {
      const outcome = !losing.has(principal) ? 'gains' : gaining.has(principal) ? 'both' : 'loses'
      outcomes.set(principal, (outcomes.get(principal) ?? new Set()).add(outcome))
    }
  }
  return new Set([...outcomes].flatMap(([principal, seen]) => (seen.size > 1 ? [principal] : [])))
}

function accessRows(
  changes: readonly AccessChange[],
  varying: ReadonlySet<string>,
  workspace: string,
  outranks: (role: number, known: number) => boolean,
): MoveAccessRow[] {
  const rows = new Map<string, MoveAccessRow>()
  for (const { principal, role_before, role_after, person } of changes) {
    const known = rows.get(principal)
    if (known && !outranks(role_after, known.role)) continue
    rows.set(principal, {
      principal,
      role: role_after,
      sameRole: role_after === role_before,
      variesByItem: varying.has(principal),
      person,
      label: person?.full_name ?? principalName(principal, workspace),
    })
  }
  return [...rows.values()].sort((a, b) => b.role - a.role)
}

function ownChange(movers: readonly NodeMovePreviewOutput['mover'][]): MoveAccessChange['own'] {
  const lost = movers.filter((mover) => mover.loses).sort((a, b) => a.role_after - b.role_after)
  const gained = movers.filter((mover) => mover.gains).sort((a, b) => b.role_after - a.role_after)
  const shown = lost[0] ?? gained[0]
  if (!shown) return null
  return {
    role: shown.role_after,
    sameRole: shown.role_after === shown.role_before,
    loses: shown.loses,
  }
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
