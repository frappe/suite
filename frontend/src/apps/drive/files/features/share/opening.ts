import { api, client } from '@/api'
import { nodeGrants, type GrantList } from '@/apps/drive/client/grants'
import { canManage, type DriveNode } from '@/apps/drive/client/types'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import type { ImperativeClient } from '@/platform/server-state/types'

export interface ShareReads {
  node: Promise<DriveNode>
  list: Promise<GrantList | null>
}

export function readShare(
  nodeId: string,
  known: DriveNode | null,
  requester: ImperativeClient = client,
): ShareReads {
  const grants = nodeGrants(nodeId, requester)
  const node = requester.query(api.drive.nodes.get, { node: nodeId, expand: 'access' })
  const early = canManage(known) ? grants.list() : null
  const list = node.then((fresh) => (canManage(fresh) ? (early ?? grants.list()) : null))
  for (const read of [node, early, list]) read?.catch(() => undefined)
  return { node, list }
}

let preloaded = false

export function preloadShareDialog(): void {
  if (preloaded || typeof window === 'undefined') return
  preloaded = true
  const load = () => {
    import('./present').catch(handleLoadFailure)
    import('./ShareDialog.vue').catch(handleLoadFailure)
  }
  if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 3000 })
  else setTimeout(load, 1500)
}
