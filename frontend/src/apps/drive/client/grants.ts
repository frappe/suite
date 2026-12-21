import { api, client, type InputOf } from '@/api'
import type { ImperativeClient } from '@/platform/server-state/types'

import type { NodeGrantsOutput } from './generated'
import { DRIVE_ROLES, type DrivePerson } from './types'

export const GENERAL = '$GENERAL'
export const PUBLIC = '$PUBLIC'
export const NEW_LINK = '$LINK'
const GROUP_PREFIX = '$GROUP:'
const LINK_PREFIX = '$LINK'

export type PrincipalKind = 'user' | 'group' | 'general' | 'public' | 'link'

export interface DriveGrant {
  node: string
  principal: string
  role: number
  expires_on: string | null
  has_password: boolean
  name?: string
  person?: DrivePerson
  sent_to?: string | null
  url?: string
}

export interface InheritedGrant {
  grant: DriveGrant
  redacted: boolean
  source_node: string
  source_title: string
}

export interface PrincipalAccess {
  principal: string
  role: number
  source_principal: string | null
  source_node: string | null
  source_title: string | null
}

export interface GrantList {
  grants: DriveGrant[]
  inherited: InheritedGrant[]
  access: PrincipalAccess[]
  owner: DrivePerson | null
}

export interface ExplainRow {
  node: string
  depth: number
  principal: string
  role: number
  expires_on: string | null
  pass: number
  held: boolean
  winner: boolean
}

export interface GrantExplanation {
  role: number
  source: string
  rows: ExplainRow[]
}

export interface GrantWrite {
  role: number
  expires_on?: string | null
  password?: string | null
  send_to?: string
  notify?: boolean
}

export type GrantPatch = Pick<GrantWrite, 'role' | 'expires_on' | 'password'>

export interface Role {
  value: number
  label: string
}

const ROLE_LABELS = new Map<string, string>(
  Object.entries({
    [DRIVE_ROLES.read]: 'View',
    [DRIVE_ROLES.comment]: 'Comment',
    [DRIVE_ROLES.upload]: 'Upload',
    [DRIVE_ROLES.edit]: 'Edit',
    [DRIVE_ROLES.manage]: 'Manage',
  }),
)

export function roleLabel(role: number): string {
  return ROLE_LABELS.get(String(role)) ?? (role <= 0 ? 'No access' : `Role ${role}`)
}

export function principalKind(principal: string): PrincipalKind {
  if (principal === GENERAL) return 'general'
  if (principal === PUBLIC) return 'public'
  if (principal.startsWith(GROUP_PREFIX)) return 'group'
  if (principal.startsWith(LINK_PREFIX)) return 'link'
  return 'user'
}

export function groupPrincipal(group: string): string {
  return `${GROUP_PREFIX}${group}`
}

export function groupName(principal: string): string {
  return principal.slice(GROUP_PREFIX.length)
}

function holdsChildren(nodeKind: string): boolean {
  return nodeKind === 'folder' || nodeKind === 'root'
}

export type RoleHolder = PrincipalKind | 'guest'

export function rolesFor(holder: RoleHolder, nodeKind: string): Role[] {
  const ceiling = {
    user: DRIVE_ROLES.manage,
    guest: DRIVE_ROLES.edit,
    group: DRIVE_ROLES.manage,
    general: DRIVE_ROLES.edit,
    link: DRIVE_ROLES.edit,
    public: DRIVE_ROLES.read,
  }[holder]
  return Object.values(DRIVE_ROLES)
    .filter((role) => role <= ceiling)
    .filter((role) => role !== DRIVE_ROLES.upload || holdsChildren(nodeKind))
    .map((value) => ({ value, label: roleLabel(value) }))
}

export function isExpired(grant: Pick<DriveGrant, 'expires_on'>, now = new Date()): boolean {
  if (!grant.expires_on) return false
  return parseStamp(grant.expires_on).getTime() <= now.getTime()
}

export function parseStamp(stamp: string): Date {
  return new Date(stamp)
}

export function endOfDayStamp(date: string): string {
  const [year = NaN, month = NaN, day = NaN] = date.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day, 23, 59, 59).toISOString().replace('.000Z', 'Z')
}

export function grantListOf(answer: NodeGrantsOutput): GrantList {
  return {
    grants: answer.grants,
    inherited: answer.inherited ?? [],
    access: answer.access ?? [],
    owner: answer.owner,
  }
}

export function nodeGrants(node: string, requester: ImperativeClient = client) {
  return {
    async list(): Promise<GrantList> {
      return grantListOf(await requester.query(api.drive.grants.list, { node, inherited: true }))
    },
    async explain(principal: string): Promise<GrantExplanation> {
      const answer = await requester.query(api.drive.grants.list, { node, principal })
      if (!answer.explain) throw new TypeError('Expected a grant explanation')
      return answer.explain
    },
    put(principal: string, write: GrantWrite): Promise<DriveGrant> {
      return requester.mutation(api.drive.grants.put, { node, principal, ...write })
    },
    async remove(principal: string, below = false): Promise<number> {
      const input: InputOf<typeof api.drive.grants.remove> = { node, principal }
      if (below) input.below = true
      const answer = await requester.mutation(api.drive.grants.remove, input)
      return answer.count
    },
    patch(grant: string, write: GrantPatch): Promise<DriveGrant> {
      return requester.mutation(
        api.drive.grants.update,
        { node, grant, ...write },
        { silent: true },
      )
    },
    async removeGrant(grant: string): Promise<number> {
      return (await requester.mutation(api.drive.grants.delete, { node, grant }, { silent: true }))
        .count
    },
    rotate(grant: string): Promise<DriveGrant> {
      return requester.mutation(api.drive.grants.rotate, { node, grant }, { silent: true })
    },
  }
}

export type NodeGrants = ReturnType<typeof nodeGrants>
