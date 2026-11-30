import { DRIVE_ROLES, hasRole, type DriveNode } from '@/apps/drive/client/types'

type Node = Pick<DriveNode, 'access'> | null | undefined

export interface LinkAccess {
  star: boolean
  visit: boolean
  documentKinds: boolean
}

export function isLinkOnly(node: Node): boolean {
  return !!node?.access?.via_link
}

export function linkAccess(node: Node, signedIn: boolean): LinkAccess {
  const ownAccess = signedIn && !isLinkOnly(node)
  return {
    star: ownAccess,
    visit: ownAccess,
    documentKinds: !isLinkOnly(node) || hasRole(node, DRIVE_ROLES.edit),
  }
}
