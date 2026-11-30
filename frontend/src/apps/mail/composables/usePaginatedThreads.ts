import { useEventListener, useIntersectionObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { Thread } from '@/apps/mail/types'
import { beginListRead } from '@/apps/mail/utils/draftsInList'

export const PAGE_LENGTH = 25
const MAX_PAGE_LENGTH = 100
const SHORTEST_ROW = 36
const CONVERSATIONS_PER_ROW = 3

export const pageLengthFor = (height: number): number => {
  const rows = Math.ceil((height / SHORTEST_ROW) * CONVERSATIONS_PER_ROW)
  return Math.min(Math.max(Math.ceil(rows / PAGE_LENGTH), 1) * PAGE_LENGTH, MAX_PAGE_LENGTH)
}

export const listPageLength = (): number => pageLengthFor(window.innerHeight)

const READ_AHEAD_VIEWS = 4

const MAX_FILL_WINDOWS = 20

export type ThreadListState = 'loading' | 'error' | 'empty' | 'list'

interface Options {
  query: () => InfiniteQueryState<unknown>
  rows: () => Thread[]
  openThreadID: () => string | undefined
  onEdgeThread: (id: string, action: 'open' | 'focus') => void
  threadKey?: (thread: Thread) => string
  fillProgress?: () => number
  framed?: () => boolean
  busy?: () => boolean
  asked?: () => boolean
  refreshesFirst?: () => boolean
}

const sortKey = (row: Thread) =>
  [row.pinned ? 1 : 0, row.returned ? 1 : 0, row.received_at] as const
const sortsAfter = (row: Thread, last: Thread) => {
  const [a, b] = [sortKey(row), sortKey(last)]
  return a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] <= b[2]
}
const isListMoved = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'type' in error && error.type === 'ListMoved'

export function usePaginatedThreads({
  query,
  rows,
  openThreadID,
  onEdgeThread,
  threadKey = (row) => row.thread_id,
  fillProgress,
  framed = () => false,
  busy = () => false,
  asked = () => true,
  refreshesFirst = () => false,
}: Options) {
  const container = useTemplateRef<HTMLElement>('mailList')
  const sentinel = useTemplateRef<HTMLElement>('loadMoreSentinel')
  const hasMore = computed(() => query().hasNext)
  const loadingMore = computed(() => query().isFetchingNext)
  const isFetching = computed(() => query().isFetching)
  const threadIDs = computed(() => rows().map(threadKey))
  const threadByOffset = (offset: number, from = openThreadID()) =>
    threadIDs.value[threadIDs.value.indexOf(from ?? '') + offset]
  let pendingEdge = false
  let nextWindow: Promise<void> | undefined
  function loadMore() {
    if (nextWindow) return nextWindow
    if (!hasMore.value || isFetching.value) return Promise.resolve()
    const pending = (async () => {
      try {
        await query().fetchNext()
      } catch (error) {
        if (isListMoved(error)) await refetch()
      }
    })()
    nextWindow = pending
    void pending.then(() => {
      if (nextWindow === pending) nextWindow = undefined
      topUpIfShort()
    })
    return pending
  }
  async function loadMoreThenOpenEdge(offset: number, action: 'open' | 'focus') {
    if (pendingEdge || offset < 0 || !hasMore.value) return
    const anchor = action === 'open' ? openThreadID() : threadIDs.value.at(-1)
    pendingEdge = true
    try {
      await loadMore()
      const next = threadByOffset(1, anchor)
      if (next) onEdgeThread(next, action)
    } finally {
      pendingEdge = false
    }
  }
  onMounted(() =>
    watch(
      () => !!openThreadID() && threadIDs.value.at(-1) === openThreadID(),
      (atEnd) => atEnd && void loadMore(),
      { immediate: true },
    ),
  )
  function refetch() {
    const settleDrafts = beginListRead()
    return query()
      .refetch()
      .then(() => settleDrafts(rows()))
      .catch(() => {})
  }
  function refreshList() {
    const list = query()
    if (!refreshesFirst() || !list.refreshFirst) return refetch()
    const settleDrafts = beginListRead()
    return list
      .refreshFirst(
        // SAFETY: the list's rows are its threads, as `rows` hands them over.
        (row) => threadKey(row as Thread),
        // SAFETY: as above, both rows are the list's threads.
        (row, last) => sortsAfter(row as Thread, last as Thread),
      )
      .then(() => settleDrafts(rows()))
      .catch(() => {
      })
  }
  const refreshOwed = ref(false)
  let settleOwed: (() => void) | undefined
  let owed: Promise<void> | undefined
  function refresh(): Promise<void> {
    if (!isFetching.value) return refreshList()
    refreshOwed.value = true
    owed ??= new Promise((resolve) => (settleOwed = resolve))
    return owed
  }
  watch(
    () => refreshOwed.value && !isFetching.value,
    (due) => {
      if (!due) return
      refreshOwed.value = false
      const settle = settleOwed
      owed = settleOwed = undefined
      void refreshList().then(settle)
    },
  )
  let fillWindows = 0
  let lastProgress = 0
  const visible = ref(false)
  useIntersectionObserver(
    sentinel,
    ([entry]) => {
      if (entry?.isIntersecting && !visible.value) {
        fillWindows = 0
        lastProgress = 0
      }
      visible.value = !!entry?.isIntersecting
      if (visible.value) void loadMore()
    },
    {
      root: container,
    },
  )
  useEventListener(
    container,
    'scroll',
    () => {
      const el = container.value
      if (!el || !hasMore.value || nextWindow || isFetching.value) return
      const below = el.scrollHeight - el.scrollTop - el.clientHeight
      if (below < el.clientHeight * READ_AHEAD_VIEWS) void loadMore()
    },
    { passive: true },
  )
  function topUpIfShort() {
    if (!visible.value || !hasMore.value || fillWindows >= MAX_FILL_WINDOWS) return
    void nextTick(() => {
      if (nextWindow || isFetching.value) return
      const el = container.value,
        marker = sentinel.value
      if (!el || !marker) return
      const bounds = el.getBoundingClientRect(),
        end = marker.getBoundingClientRect()
      if (end.top >= bounds.bottom || end.bottom <= bounds.top) return
      const progress = fillProgress?.() ?? rows().length
      if (progress <= lastProgress) return
      lastProgress = progress
      fillWindows += 1
      void loadMore()
    })
  }
  onMounted(() => watch(isFetching, (fetching) => !fetching && topUpIfShort()))
  const listState = computed<ThreadListState>(() => {
    const state = query()
    if (busy()) return 'loading'
    if (rows().length) return 'list'
    if (!asked()) return 'empty'
    if (state.status === 'pending' || state.isFetching) return 'loading'
    return state.status === 'error' ? 'error' : 'empty'
  })
  const listFramed = computed(
    () => listState.value === 'list' || listState.value === 'loading' || framed(),
  )
  return {
    listState,
    listFramed,
    container,
    refetch,
    refresh,
    hasMore,
    loadingMore,
    isFetching,
    canGoNext: hasMore,
    threadIDs,
    threadByOffset,
    loadMoreThenOpenEdge,
    topUpIfShort,
    scrollListToTop: () =>
      container.value?.scrollTo({
        top: 0,
      }),
  }
}
