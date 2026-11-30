import type { DriveBatchResult, DriveFailure } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

export const MAX_BATCH_NODES = 200

export async function inBatches(
  nodes: readonly string[],
  send: (nodes: string[]) => Promise<DriveBatchResult>,
  size = MAX_BATCH_NODES,
): Promise<DriveBatchResult> {
  const merged: DriveBatchResult = { ok: [], failed: [] }
  for (let start = 0; start < nodes.length; start += size) {
    try {
      const result = await send(nodes.slice(start, start + size))
      merged.ok.push(...result.ok)
      merged.failed.push(...result.failed)
    } catch (cause) {
      if (start === 0) throw cause
      merged.failed.push(...nodes.slice(start).map((node) => refusal(node, cause)))
      break
    }
  }
  return merged
}

export function refusal(node: string, cause: unknown): DriveFailure {
  return {
    node,
    type: cause instanceof TransportError ? cause.type : 'Error',
    message:
      cause instanceof TransportError && cause.type !== 'NetworkError'
        ? __(cause.message)
        : __('Could not complete the action'),
  }
}
