import { useEventListener, useIntersectionObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { Thread } from '@/apps/mail/types'
import { beginListRead } from '@/apps/mail/utils/draftsInList'

/** Rows per window, the fewest a list asks for; the server reports whether another window exists. */
export const PAGE_LENGTH = 25
// The most a window holds: the server refuses more (ALL_INBOX_MAX_LIMIT).
const MAX_PAGE_LENGTH = 100
// The shortest a list row stands, in pixels, so a window sized by it never falls short of the view.
const SHORTEST_ROW = 36
// Conversations a row stands for, taken high: a stack folds three or more into one, and a busy
// Inbox's 25 newest filled 622 px of rows, its 50 newest 657. Reading more costs the server little
// (0.25 s for 25 rows, 0.26 s for 75, 0.31 s for 100); reading again costs a round trip.
const CONVERSATIONS_PER_ROW = 3

/**
 * Rows per window for a list as tall as `height`: enough to fill it though stacks fold them, in steps
 * of PAGE_LENGTH. A list that fills the view at once asks for no second window on the way in.
 */
export const pageLengthFor = (height: number): number => {
  const rows = Math.ceil((height / SHORTEST_ROW) * CONVERSATIONS_PER_ROW)
  return Math.min(Math.max(Math.ceil(rows / PAGE_LENGTH), 1) * PAGE_LENGTH, MAX_PAGE_LENGTH)
}

/**
 * Rows per window for a list opened in this window, fixed for the list's life: a window is part of
 * the list's query, and resizing the browser shouldn't read it again.
 */
export const listPageLength = (): number => pageLengthFor(window.innerHeight)

// Views of rows still below the reader when the next window is asked for, so it is in before they
// reach the end: a window takes about 0.4 s, and a hard fling covers 4,000 px a second. Only on a
// scroll: a list as it opens fills its view and asks for nothing more (see pageLengthFor).
const READ_AHEAD_VIEWS = 4

// Windows one fill episode may pull before it gives up (see topUpIfShort). Far more than any viewport
// needs — the cap only catches the case where the fill can never succeed: every window absorbed into
// the trailing stack row, which adds no height, so the sentinel stays in view and the list would walk
// the whole mailbox 25 threads at a time.
const MAX_FILL_WINDOWS = 20

/**
 * What stands in the list's place: its rows in outline, the refusal with a way to ask again, the
 * empty message, or the rows.
 */
export type ThreadListState = 'loading' | 'error' | 'empty' | 'list'

/**
 * Reading the list again, keyboard navigation, viewport filling and the list's state over
 * engine-owned pages.
 */
interface Options {
  query: () => InfiniteQueryState<unknown>
  rows: () => Thread[]
  openThreadID: () => string | undefined
  onEdgeThread: (id: string, action: 'open' | 'focus') => void
  threadKey?: (thread: Thread) => string
  fillProgress?: () => number
  /**
   * Whether the list's frame (toolbar, Inbox tabs, filter chips, search header) stays up around an
   * empty or refused list, so the reader can leave it by them: a split Inbox, a filtered list.
   */
  framed?: () => boolean
  /** Work under way that will change the whole list (emptying the folder): the list waits for it. */
  busy?: () => boolean
  /** Whether there is a list to ask for at all; a search waits for its query, and is empty till then. */
  asked?: () => boolean
  /**
   * Whether a refresh reads only the first window again (see refreshFirst): a cursor-paged list,
   * whose changed rows come to its top. An offset-paged one (a search) reads every window again.
   */
  refreshesFirst?: () => boolean
}

// Where a row sorts in a list, as the server sorts it: pinned first, then returned, then newest. A
// row a refresh no longer finds in the first window but sorts after its end was pushed down, not
// removed (see refreshFirstPage).
const sortKey = (row: Thread) =>
  [row.pinned ? 1 : 0, row.returned ? 1 : 0, row.received_at] as const
const sortsAfter = (row: Thread, last: Thread) => {
  const [a, b] = [sortKey(row), sortKey(last)]
  return a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] <= b[2]
}
// The server's answer to a window asked from where the list no longer is (see ListMoved in
// suite/mail/conversations.py).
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
  // The next window while it is on its way: asked for again meanwhile (Next at the last loaded
  // thread, as it loads ahead), it is waited for rather than skipped.
  let nextWindow: Promise<void> | undefined
  function loadMore() {
    if (nextWindow) return nextWindow
    if (!hasMore.value || isFetching.value) return Promise.resolve()
    const pending = (async () => {
      try {
        await query().fetchNext()
      } catch (error) {
        // The message the window was to start from no longer stands for its conversation (a reply
        // came, it was read or filed elsewhere): the list is read again, as deep as it was loaded,
        // and goes on from there. Any other refusal the query state holds.
        if (isListMoved(error)) await refetch()
      }
    })()
    nextWindow = pending
    void pending.then(() => {
      if (nextWindow === pending) nextWindow = undefined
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
  // A thread open at the end of what is loaded brings in the next window, so the one after it is
  // there to step or swipe to (see useThreadSwipe) before it is asked for. Once mounted: the caller
  // may declare its rows further down.
  onMounted(() =>
    watch(
      () => !!openThreadID() && threadIDs.value.at(-1) === openThreadID(),
      (atEnd) => atEnd && void loadMore(),
      { immediate: true },
    ),
  )
  /**
   * Read the list again from its first window. Every such read goes through here: its rows settle
   * the drafts shown on them (see beginListRead).
   */
  function refetch() {
    const settleDrafts = beginListRead()
    return query()
      .refetch()
      .then(() => settleDrafts(rows()))
      .catch(() => {
        /* Query state holds the refusal. */
      })
  }
  // A refresh on news of a change (a push, a poll, the Refresh button): the first window, which holds
  // what changed, merged into what is loaded, rather than every loaded window read again (P8).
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
        /* Query state holds the refusal. */
      })
  }
  // A refresh asked while the list is being read waits for that read rather than being dropped: the
  // change that asked for it may have reached the server after the read went out.
  const refreshOwed = ref(false)
  // Settles every refresh asked while the read under way was out, once the read owed them is in.
  let settleOwed: (() => void) | undefined
  let owed: Promise<void> | undefined
  /** Read the list again, now or once the read under way is in; settles when that read is in. */
  function refresh(): Promise<void> {
    if (!isFetching.value) return refreshList()
    refreshOwed.value = true
    owed ??= new Promise((resolve) => (settleOwed = resolve))
    return owed
  }
  // Reads nothing of the query until a refresh is owed: the source runs at setup, and a caller may
  // declare its query further down.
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
  // A refusal stands in for the list only while there is nothing to show: a failed refresh of a
  // loaded list keeps its rows. Asking again shows the outline, not the stale refusal.
  const listState = computed<ThreadListState>(() => {
    const state = query()
    if (busy()) return 'loading'
    if (rows().length) return 'list'
    if (!asked()) return 'empty'
    if (state.status === 'pending' || state.isFetching) return 'loading'
    return state.status === 'error' ? 'error' : 'empty'
  })
  // The frame stands around rows, and around rows on their way: it is there before them, so nothing
  // moves when they land. An empty or refused list fills the whole view unless it is `framed`.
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
