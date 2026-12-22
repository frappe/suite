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
  type PrincipalAccess,
  type PrincipalKind,
} from '@/apps/drive/client/grants'
import { DRIVE_ROLES, type DrivePerson } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

export interface LocalRow {
  grant: DriveGrant
  kind: PrincipalKind
  expired: boolean
  denied: boolean
  higher: PrincipalAccess | null
  deniable: boolean
}

export interface InheritedRow {
  entry: InheritedGrant
  kind: PrincipalKind
  access: PrincipalAccess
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
  isGuest: boolean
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
  const access = new Map(list.access.map((entry) => [entry.principal, entry]))
  const local = list.grants.map((grant): LocalRow => {
    const kind = principalKind(grant.principal)
    const expired = isExpired(grant, now)
    const denied = grant.role <= 0
    const real = access.get(grant.principal)
    const higher = !expired && !denied && real && real.role > grant.role ? real : null
    const isInherited = list.inherited.some(
      (entry) => entry.grant.principal === grant.principal && entry.grant.role > 0,
    )
    return {
      grant,
      kind,
      expired,
      denied,
      higher,
      deniable: kind !== 'link' && kind !== 'public' && (higher !== null || isInherited),
    }
  })
  const localPrincipals = new Set(list.grants.map((grant) => grant.principal))
  const shown = new Set(local.filter((row) => !row.expired).map((row) => row.grant.principal))

  const parts = new Map<string, InheritedPart>()
  for (const entry of list.inherited) {
    if (entry.grant.principal === owner) continue
    const kind = principalKind(entry.grant.principal)
    if (kind === 'user' || kind === 'group') {
      if (shown.has(entry.grant.principal)) continue
      shown.add(entry.grant.principal)
    }
    const real = access.get(entry.grant.principal) ?? inheritedAccess(entry)
    const deniable =
      real.role > 0 &&
      !entry.redacted &&
      !(isRoot && kind === 'public') &&
      !localPrincipals.has(entry.grant.principal)
    const part = parts.get(entry.source_node) ?? {
      node: entry.source_node,
      title: entry.source_title,
      rows: [],
    }
    part.rows.push({ entry, kind, access: real, deniable })
    parts.set(entry.source_node, part)
  }

  return {
    owner: list.owner,
    people: local.filter(
      (row) => (row.kind === 'user' || row.kind === 'group') && row.grant.principal !== owner,
    ),
    organization: generalAccess(GENERAL, local, list),
    public: isRoot ? null : generalAccess(PUBLIC, local, list),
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

function generalAccess(principal: string, local: LocalRow[], list: GrantList): GeneralAccess {
  const row = local.find((candidate) => candidate.grant.principal === principal)
  const real = list.access.find((entry) => entry.principal === principal)
  const deciding = list.inherited.find(
    (entry) =>
      entry.grant.principal === principal && (!real || entry.source_node === real.source_node),
  )
  const applies = deciding && deciding.grant.role > 0 ? deciding : null
  if (row?.expired) return { state: 'expired', row, entry: applies }
  if (row?.denied) return { state: 'denied', row }
  if (row) return { state: 'local', row }
  return applies ? { state: 'inherited', entry: applies } : { state: 'off' }
}

function inheritedAccess(entry: InheritedGrant): PrincipalAccess {
  return {
    principal: entry.grant.principal,
    role: entry.grant.role,
    source_principal: entry.grant.principal,
    source_node: entry.source_node,
    source_title: entry.source_title,
  }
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

interface Offer {
  principal: string
  role: number
  depth: number
}

function resolveRole(rows: Offer[]): number {
  const tierOf = (row: Offer) => OWN_TIER[principalKind(row.principal)]
  const own = rows.filter((row) => tierOf(row) !== undefined)
  const open = rows.filter((row) => tierOf(row) === undefined)
  const byTier = (row: Offer) => -(tierOf(row) ?? 0)
  const byRole = (row: Offer) => (row.role > 0 ? 1 : 0)

  const held = decide(own, byTier)
  if (held?.role !== 0) return Math.max(held?.role ?? 0, decide(open, byRole)?.role ?? 0)
  const named = own.filter((row) => row.principal !== GENERAL)
  if (decide(named, byTier)?.role === 0) return 0
  return (
    decide(
      open.filter((row) => row.depth > held.depth),
      byRole,
    )?.role ?? 0
  )
}

function decide(rows: Offer[], order: (row: Offer) => number): Offer | null {
  const isAhead = (row: Offer, other: Offer) =>
    row.depth !== other.depth ? row.depth > other.depth : order(row) > order(other)
  const denies = rows.filter((row) => row.role === 0)
  const deny = denies.reduce<Offer | null>(
    (top, row) => (top && !isAhead(row, top) ? top : row),
    null,
  )
  const standing = rows.filter((row) => row.role > 0 && (!deny || isAhead(row, deny)))
  return standing.reduce<Offer | null>(
    (top, row) => (top && top.role >= row.role ? top : row),
    deny,
  )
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
  const named = [
    ...sections.people.map((row) => row.grant).filter(gives),
    ...sections.inherited.flatMap((part) =>
      part.rows
        .filter((row) => (row.kind === 'user' || row.kind === 'group') && row.access.role > 0)
        .map((row) => row.entry.grant),
    ),
  ].map((grant) => grant.person?.full_name ?? principalLabel(grant.principal))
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
