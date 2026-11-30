import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'

import { api, useQuery } from '@/api'
import type { DriveNode } from '@/apps/drive/client/types'
import { nodeIcon, nodeIconTint } from '@/apps/drive/files/internal/icons'
import { locationTitle } from '@/apps/drive/files/internal/locations'
import type { PaletteSearch } from '@/platform/contracts'

const RESULT_LIMIT = 20

export function usePaletteSearch(
  term: () => string | false,
  routeOf: (node: DriveNode) => RouteLocationRaw,
): PaletteSearch {
  const found = useQuery(api.drive.views.list, () => {
    const text = term()
    return text ? { view: 'search', term: text, limit: RESULT_LIMIT, expand: 'breadcrumbs' } : false
  })
  const roots = useQuery(api.drive.roots.list, () => (term() ? {} : false))
  const results = computed(() =>
    (found.data?.rows ?? [])
      .filter((row): row is DriveNode => 'name' in row && row.kind !== 'link')
      .map((node) => {
        const parent = node.breadcrumbs?.at(-1)
        return {
          id: node.name,
          title: node.title,
          icon: `${nodeIcon(node)} ${nodeIconTint(node)}`,
          location: parent ? locationTitle(parent, roots.data) : undefined,
          to: routeOf(node),
        }
      }),
  )
  return {
    get results() {
      return results.value
    },
    get isFetching() {
      return found.isFetching
    },
    cancel: () => found.cancel(),
  }
}
