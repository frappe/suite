import { computed, getCurrentInstance, ref } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { canManage, type DriveBatchResult } from '@/apps/drive/client/types'
import { presentDialog } from '@/platform/dialog-host'
import { confirm, toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { inBatches } from '../batches'
import type { BatchVerb } from '../batchResult'
import { announceRestore, ONE_LINE, shortSubject, subject, type ChangedItem } from '../changeToast'

const DESTINATION_REQUIRED = 'DriveRestoreDestinationRequired'

export function useTrashActions(root: () => string | null) {
  const context = getCurrentInstance()!.appContext
  const outcome = ref<DriveBatchResult | null>(null)
  const verb = ref<BatchVerb>('restored')
  const restoring = useMutation(api.drive.nodes.batch, {
    silent: true,
  })
  const purging = useMutation(api.drive.nodes.purgeBatch, {
    silent: true,
  })
  const emptying = useMutation(api.drive.roots.emptyTrash, {
    silent: true,
  })
  const rootDetail = useQuery(api.drive.nodes.get, () => {
    const id = root()
    return id
      ? {
          node: id,
          expand: 'access',
        }
      : false
  })
  const canEmptyTrash = computed(() => canManage(rootDetail.data))
  const pending = computed(() => restoring.isPending || purging.isPending || emptying.isPending)

  async function restore(items: readonly ChangedItem[]): Promise<DriveBatchResult | null> {
    try {
      const first = await inBatches(
        items.map((item) => item.node),
        (nodes) => restoring.run({ nodes, patch: { state: 'Active' } }),
      )
      const homeless = first.failed.filter((failure) => failure.type === DESTINATION_REQUIRED)
      const rootId = root()
      if (!homeless.length || !rootId) return reportRestore(items, first)
      const parent = await presentDialog<string>(
        context,
        () => import('./RestoreDestinationDialog.vue'),
        {
          root: rootId,
          nodes: homeless.map((failure) => failure.node),
          titles: items.flatMap((item) =>
            homeless.some((failure) => failure.node === item.node) ? [item.title] : [],
          ),
        },
        'choose',
      )
      if (!parent) return reportRestore(items, first)
      return restoreInto(
        items,
        first,
        homeless.map((failure) => failure.node),
        parent,
      )
    } catch {
      offerRetry(__('Could not restore {0}', [subject(items)]), restoring.error, () =>
        restore(items),
      )
      return null
    }
  }

  async function restoreInto(
    items: readonly ChangedItem[],
    first: DriveBatchResult,
    nodes: string[],
    parent: string,
  ): Promise<DriveBatchResult | null> {
    try {
      const second = await inBatches(nodes, (chunk) =>
        restoring.run({ nodes: chunk, patch: { state: 'Active', parent_node: parent } }),
      )
      return reportRestore(items, {
        ok: [...first.ok, ...second.ok],
        failed: [
          ...first.failed.filter((failure) => failure.type !== DESTINATION_REQUIRED),
          ...second.failed,
        ],
      })
    } catch {
      const homeless = items.filter((item) => nodes.includes(item.node))
      offerRetry(__('Could not restore {0}', [subject(homeless)]), restoring.error, () =>
        restoreInto(items, first, nodes, parent),
      )
      return null
    }
  }

  function reportRestore(
    items: readonly ChangedItem[],
    result: DriveBatchResult,
  ): DriveBatchResult {
    announceRestore(items.filter((item) => result.ok.includes(item.node)))
    show(result, 'restored')
    return result
  }
  async function purge(items: readonly ChangedItem[]): Promise<DriveBatchResult | null> {
    const [only] = items
    const agreed = await confirm({
      title:
        items.length === 1 && only
          ? __('Delete “{0}” forever?', [only.title])
          : __('Delete {0} items forever?', [String(items.length)]),
      message: __('You cannot undo this.'),
      confirmLabel: __('Delete forever'),
      destructive: true,
    })
    if (!agreed) return null
    return runPurge(items)
  }

  async function runPurge(items: readonly ChangedItem[]): Promise<DriveBatchResult | null> {
    try {
      const result = await inBatches(
        items.map((item) => item.node),
        (nodes) => purging.run({ nodes }),
      )
      const deleted = items.filter((item) => result.ok.includes(item.node))
      if (deleted.length)
        toast.success(__('Deleted {0} forever', [shortSubject(deleted)]), ONE_LINE)
      show(result, 'deleted forever')
      return result
    } catch {
      offerRetry(__('Could not delete {0} forever', [subject(items)]), purging.error, () =>
        runPurge(items),
      )
      return null
    }
  }
  async function emptyAll(): Promise<number | null> {
    const rootId = root()
    if (!rootId || !canEmptyTrash.value) return null
    const agreed = await confirm({
      title: __('Empty trash?'),
      message: __('Delete everything in Trash forever? You cannot undo this.'),
      confirmLabel: __('Empty trash'),
      destructive: true,
    })
    if (!agreed) return null
    return runEmpty(rootId)
  }
  async function runEmpty(rootId: string): Promise<number | null> {
    try {
      const result = await emptying.run({
        root: rootId,
      })
      outcome.value = null
      toast.success(
        result.count === 1
          ? __('Deleted 1 item forever')
          : __('Deleted {0} items forever', [result.count]),
      )
      return result.count
    } catch {
      offerRetry(__('Could not empty Trash'), emptying.error, () => runEmpty(rootId))
      return null
    }
  }

  function offerRetry(title: string, error: Error | null, again: () => unknown) {
    toast.error(title, {
      description:
        error instanceof TransportError && error.type !== 'NetworkError'
          ? __(error.message)
          : undefined,
      duration: 10_000,
      action: {
        label: __('Retry'),
        onClick: () => void again(),
      },
    })
  }
  function show(result: DriveBatchResult, nextVerb: BatchVerb) {
    outcome.value = result
    verb.value = nextVerb
  }
  return {
    outcome,
    verb,
    pending,
    canEmptyTrash,
    restore,
    purge,
    emptyTrash: emptyAll,
    dismissOutcome: () => {
      outcome.value = null
    },
  }
}
