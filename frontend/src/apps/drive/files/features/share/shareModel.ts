import {
  GENERAL,
  groupName,
  isExpired,
  principalKind,
  PUBLIC,
  roleLabel,
  type DriveGrant,
  type GrantExplanation,
  type GrantList,
  type InheritedGrant,
  type PrincipalKind,
} from '@/apps/drive/client/grants'
import { DRIVE_ROLES, type DrivePerson } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

export interface LocalRow {
  grant: DriveGrant
  kind: PrincipalKind
  expired: boolean
  denied: boolean
}

export interface InheritedRow {
  entry: InheritedGrant
  kind: PrincipalKind
  deniable: boolean
}

export interface InheritedPart {
  node: string
  title: string
  rows: InheritedRow[]
}

export interface PickedPerson {
  principal: string
  kind: 'user' | 'group' | 'email'
  label: string
  name: string | null
  isGuest?: boolean
}

export type GeneralAccess =
  | { state: 'off' }
  | { state: 'local'; row: LocalRow }
  | { state: 'denied'; row: LocalRow }
  | { state: 'inherited'; entry: InheritedGrant }
  | { state: 'expired'; row: LocalRow; entry: InheritedGrant | null }

export interface ShareSections {
  owner: DrivePerson | null
  people: LocalRow[]
  organization: GeneralAccess
  public: GeneralAccess | null
  links: LocalRow[] | null
  inherited: InheritedPart[]
}

export function shareSections(list: GrantList, nodeKind: string, now = new Date()): ShareSections {
  const isRoot = nodeKind === 'root'
  const owner = list.owner?.id ?? null
  const local = list.grants.map((grant): LocalRow => ({
    grant,
    kind: principalKind(grant.principal),
    expired: isExpired(grant, now),
    denied: grant.role <= 0,
  }))
  const localPrincipals = new Set(list.grants.map((grant) => grant.principal))

  const parts = new Map<string, InheritedPart>()
  for (const entry of list.inherited) {
    if (entry.grant.principal === owner) continue
    const kind = principalKind(entry.grant.principal)
    const deniable =
      entry.grant.role > 0 &&
      !entry.redacted &&
      !(isRoot && kind === 'public') &&
      !localPrincipals.has(entry.grant.principal)
    const part = parts.get(entry.source_node) ?? {
      node: entry.source_node,
      title: entry.source_title,
      rows: [],
    }
    part.rows.push({ entry, kind, deniable })
    parts.set(entry.source_node, part)
  }

  return {
    owner: list.owner,
    people: local.filter(
      (row) => (row.kind === 'user' || row.kind === 'group') && row.grant.principal !== owner,
    ),
    organization: generalAccess(GENERAL, local, list.inherited),
    public: isRoot ? null : generalAccess(PUBLIC, local, list.inherited),
    links: isRoot ? null : local.filter((row) => row.kind === 'link'),
    inherited: [...parts.values()],
  }
}

export function isPublicFromAncestor(sections: ShareSections): boolean {
  const nearest = sections.inherited
    .flatMap((part) => part.rows)
    .find((row) => row.kind === 'public')
  return (nearest?.entry.grant.role ?? 0) > 0
}

export function isOpen(access: GeneralAccess | null): boolean {
  return (
    access?.state === 'local' ||
    access?.state === 'inherited' ||
    (access?.state === 'expired' && access.entry !== null)
  )
}

function generalAccess(
  principal: string,
  local: LocalRow[],
  inherited: InheritedGrant[],
): GeneralAccess {
  const row = local.find((candidate) => candidate.grant.principal === principal)
  const nearest = inherited.find((entry) => entry.grant.principal === principal)
  const applies = nearest && nearest.grant.role > 0 ? nearest : null
  if (row?.expired) return { state: 'expired', row, entry: applies }
  if (row?.denied) return { state: 'denied', row }
  if (row) return { state: 'local', row }
  return applies ? { state: 'inherited', entry: applies } : { state: 'off' }
}

export interface GrantChange {
  principal: string
  role: number | null
}

export function roleAfter(
  explanation: GrantExplanation,
  node: string,
  change: GrantChange,
  me: string,
): number {
  const rows = explanation.rows
  const nodeDepth =
    rows.find((row) => row.node === node)?.depth ??
    Math.max(-1, ...rows.map((row) => row.depth)) + 1
  const held = (principal: string) =>
    principal === me ||
    principal === GENERAL ||
    principal === PUBLIC ||
    rows.some((row) => row.principal === principal && row.held)
  const after = rows
    .filter((row) => row.held && !(row.node === node && row.principal === change.principal))
    .map(({ principal, role, depth }) => ({ principal, role, depth }))
  if (change.role !== null && held(change.principal)) {
    after.push({ principal: change.principal, role: change.role, depth: nodeDepth })
  }
  return resolveRole(after)
}

const OWN_TIER: Partial<Record<PrincipalKind, number>> = { user: 0, group: 1, general: 2 }

function resolveRole(rows: { principal: string; role: number; depth: number }[]): number {
  let own: number | null = null
  let ownDepth = -1
  let ownTier = 9
  let open: number | null = null
  let openDepth = -1
  for (const { principal, role, depth } of rows) {
    const tier = OWN_TIER[principalKind(principal)]
    if (tier === undefined) {
      if (depth > openDepth) [open, openDepth] = [role, depth]
      else if (depth === openDepth && role > (open ?? 0)) open = role
    } else if (depth > ownDepth || (depth === ownDepth && tier < ownTier)) {
      ;[own, ownDepth, ownTier] = [role, depth, tier]
    } else if (depth === ownDepth && tier === ownTier) {
      own = own === 0 || role === 0 ? 0 : Math.max(own ?? 0, role)
    }
  }
  return own === 0 ? 0 : Math.max(own ?? 0, open ?? 0)
}

export function remainingAccess(
  who: string,
  principal: string,
  explanation: GrantExplanation,
  titles: ReadonlyMap<string, string>,
  labelOf: (principal: string) => string,
): string | null {
  if (explanation.role <= 0) return null
  const winner = explanation.rows.find((row) => row.winner)
  if (!winner) return `${who} still has access.`
  if (winner.principal !== principal)
    return `${who} still has access through ${labelOf(winner.principal)}.`
  const title = titles.get(winner.node)
  return title ? `${who} still has access from “${title}”.` : `${who} still has access.`
}

export function sharedWith(
  list: GrantList,
  nodeKind: string,
  workspace: string,
  now = new Date(),
): string[] {
  const sections = shareSections(list, nodeKind, now)
  const gives = (grant: DriveGrant) => grant.role > 0 && !isExpired(grant, now)
  const local = new Set(list.grants.map((grant) => grant.principal))
  const named = [
    ...sections.people.map((row) => row.grant),
    ...sections.inherited.flatMap((part) =>
      part.rows.flatMap((row) => {
        if (row.kind !== 'user' && row.kind !== 'group') return []
        const grant = row.entry.grant
        return !local.has(grant.principal) ? [grant] : []
      }),
    ),
  ].flatMap((grant) =>
    gives(grant) ? [grant.person?.full_name ?? principalLabel(grant.principal)] : [],
  )
  const links = [
    ...(sections.links ?? []).map((row) => row.grant),
    ...list.inherited
      .map((entry) => entry.grant)
      .filter((grant) => principalKind(grant.principal) === 'link'),
  ].filter(gives).length
  return [
    ...new Set(named),
    ...(isOpen(sections.organization) ? [organizationLabel(workspace)] : []),
    ...(isOpen(sections.public) ? [principalLabel(PUBLIC)] : []),
    ...(links ? [links === 1 ? '1 share link' : `${links} share links`] : []),
  ]
}

export function abilityLabel(role: number): string {
  if (role === DRIVE_ROLES.read) return __('Can view')
  if (role === DRIVE_ROLES.comment) return __('Can comment')
  if (role === DRIVE_ROLES.upload) return __('Can upload')
  if (role === DRIVE_ROLES.edit) return __('Can edit')
  if (role === DRIVE_ROLES.manage) return __('Can manage')
  return __(roleLabel(role))
}

export function organizationLabel(workspace = ''): string {
  return workspace ? `Everyone at ${workspace}` : 'Everyone in your organization'
}

export function principalLabel(
  principal: string,
  users: ReadonlyMap<string, string> = new Map(),
  workspace = '',
): string {
  switch (principalKind(principal)) {
    case 'general':
      return organizationLabel(workspace)
    case 'public':
      return 'Public on the web'
    case 'group':
      return groupName(principal)
    case 'link':
      return 'Share link'
    case 'user':
      return users.get(principal) ?? principal
  }
}
