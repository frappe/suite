import { computed } from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { DriveNode } from '@/apps/drive/client/types'

import { withRows } from './heldRows'

export function recentFiles<Row extends DriveNode>(
  source: InfiniteQueryState<Row>,
  applies: () => boolean,
): InfiniteQueryState<Row> {
  const rows = computed(() => {
    const all = source.rows
    return applies() ? all.filter((row) => row.kind !== 'folder') : all
  })
  return withRows(source, () => rows.value)
}
