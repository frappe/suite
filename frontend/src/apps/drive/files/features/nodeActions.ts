import { canManage, DRIVE_ROLES, hasRole, type DriveNode } from '@/apps/drive/client/types'

import { linkAccess } from './linkAccess'

export interface NodeActions {
  openInNewTab: boolean
  share: boolean
  copyLink: boolean
  download: boolean
  rename: boolean
  move: boolean
  copy: boolean
  star: boolean
  trash: boolean
  restore: boolean
  deleteForever: boolean
}

export type ActionNode = Pick<DriveNode, 'name' | 'kind' | 'state' | 'trash_root' | 'access'>

export function canRename(node: Pick<DriveNode, 'access'> & { state: string }): boolean {
  return node.state === 'Active' && hasRole(node, DRIVE_ROLES.edit)
}

export function nodeActions(node: ActionNode, signedIn: boolean): NodeActions {
  const edit = hasRole(node, DRIVE_ROLES.edit)
  const manage = canManage(node)
  if (node.state !== 'Active') {
    const trashRoot = node.trash_root === node.name
    return {
      openInNewTab: false,
      share: false,
      copyLink: false,
      download: node.kind === 'file',
      rename: false,
      move: false,
      copy: false,
      star: false,
      trash: false,
      restore: trashRoot && (edit || manage),
      deleteForever: trashRoot && manage,
    }
  }
  return {
    openInNewTab: true,
    share: manage,
    copyLink: true,
    download: true,
    rename: canRename(node),
    move: edit,
    copy: true,
    star: linkAccess(node, signedIn).star,
    trash: edit,
    restore: false,
    deleteForever: false,
  }
}

export function allAllow(
  nodes: readonly ActionNode[],
  action: keyof NodeActions,
  signedIn: boolean,
): boolean {
  return nodes.length > 0 && nodes.every((node) => nodeActions(node, signedIn)[action])
}
