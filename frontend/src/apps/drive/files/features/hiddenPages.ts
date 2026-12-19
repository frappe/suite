import { watch } from 'vue'

import type { InfiniteQueryState } from '@/api'

export function fetchHiddenPages(
  ready: () => boolean,
  shown: () => number,
  query: InfiniteQueryState<unknown>,
  sources: () => unknown,
) {
  watch(
    [sources, ready, shown, () => [query.status, query.hasNext, query.isFetchingNext, query.error]],
    () => {
      if (
        ready() &&
        !shown() &&
        query.status === 'success' &&
        query.hasNext &&
        !query.isFetchingNext &&
        !query.error
      )
        void query.fetchNext()
    },
    { immediate: true },
  )
}
