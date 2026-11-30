import type { AppContext } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'
import { presentDialog } from '@/platform/dialog-host'

import type { ShareReads } from './opening'

export async function presentShareDialog(
  node: string,
  context?: AppContext,
  known?: DriveNode,
  reads?: ShareReads,
): Promise<boolean> {
  return (
    (await presentDialog<boolean>(
      context,
      () => import('./ShareDialog.vue'),
      { node, known, reads },
      'changed',
    )) ?? false
  )
}
