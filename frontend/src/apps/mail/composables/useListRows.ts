import { useEventListener } from '@vueuse/core'
import { computed, nextTick, ref, watch, type Ref } from 'vue'

import { CURSOR_BAR_CLASS, OPEN_BAR_CLASS } from '@/apps/mail/constants'
import { userStore } from '@/apps/mail/stores/user'
import type { Thread } from '@/apps/mail/types'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { dateGroup, PINNED_GROUP, RETURNED_GROUP } from '@/apps/mail/utils/dateGroups'
import { buildListRows, type ListRow, type StackRow } from '@/apps/mail/utils/threadStacks'

type GroupRow = { type: 'group'; key: string; dateKey: string }

export type NavRow = ListRow | GroupRow

interface ListRowsOptions {
  threads: () => Thread[]
  rowKey: (thread: Thread) => string
  threadKey?: (thread: Thread) => string
  stackingEnabled?: () => boolean
  openThreadID: () => string | undefined
  onOpenThreadHidden: () => void
  container: Ref<HTMLElement | null>
  pinsLead?: () => boolean
  hasMore?: () => boolean
}

const inView = (row: Element, list: Element) => {
  const shown = list.getBoundingClientRect()
  const { top, bottom } = row.getBoundingClientRect()
  return top >= shown.top && bottom <= shown.bottom
}

export const useListRows = ({
  threads,
  rowKey,
  threadKey = (thread: Thread) => thread.thread_id,
  stackingEnabled = () => true,
  pinsLead = () => false,
  hasMore = () => false,
  openThreadID,
  onOpenThreadHidden,
  container,
}: ListRowsOptions) => {
  const { isMobile } = useScreenSize()
  const { userResource } = userStore()

  const groupedByDate = computed(() => !!userResource.data?.group_by_date)

  const headersVisible = computed(() => groupedByDate.value && !isMobile.value)

  const ordered = computed(() => {
    const loaded = threads()
    if (!pinsLead()) return loaded
    const later = (a: Thread, b: Thread) =>
      (b.pinned ?? 0) - (a.pinned ?? 0) ||
      (b.returned ?? 0) - (a.returned ?? 0) ||
      (b.received_at ?? '').localeCompare(a.received_at ?? '')
    const sorted = [...loaded].sort(later)
    const last = loaded.findLast((thread) => !thread.pinned && !thread.returned)
    if (!hasMore() || !last) return sorted
    return sorted.filter((thread) => later(thread, last) <= 0 || thread === last)
  })

  const groupedThreads = computed<Record<string, Thread[]>>(() => {
    const pinned = ordered.value.filter((thread) => thread.pinned)
    const returned = ordered.value.filter((thread) => !thread.pinned && thread.returned)
    const leading: Record<string, Thread[]> = {}
    if (pinned.length) leading[PINNED_GROUP] = pinned
    if (returned.length) leading[RETURNED_GROUP] = returned
    return ordered.value.reduce((groups: Record<string, Thread[]>, thread: Thread) => {
      if (thread.pinned || thread.returned) return groups
      const date = dateGroup(thread.received_at)
      if (!groups[date]) groups[date] = []
      groups[date].push(thread)
      return groups
    }, leading)
  })

  const getGroupThreads = (group: string) => groupedThreads.value[group]?.map(threadKey)

  const isLastGroup = (key: string) => Object.keys(groupedThreads.value).at(-1) === key

  const collapsedGroups = ref<string[]>([])

  watch(groupedByDate, () => (collapsedGroups.value = []))

  const expandedStacks = ref(new Set<string>())

  const isRunExpanded = (run: Thread[]) => run.some((t) => expandedStacks.value.has(threadKey(t)))

  const groupedRows = computed<Record<string, ListRow[]>>(() =>
    Object.fromEntries(
      Object.entries(groupedThreads.value).map(([key, group]) => [
        key,
        buildListRows(group, {
          rowKey,
          isExpanded: isRunExpanded,
          enabled: stackingEnabled(),
        }),
      ]),
    ),
  )

  const visibleThreadCount = computed(() => {
    let count = 0
    for (const [dateKey, rows] of Object.entries(groupedRows.value)) {
      if (headersVisible.value && collapsedGroups.value.includes(dateKey)) continue
      for (const row of rows) {
        if (row.type === 'stack') count += row.threads.length
        else if (!row.inStack) count++
      }
    }
    return count
  })

  const navigableRows = computed<NavRow[]>(() => {
    const rows: NavRow[] = []
    for (const [dateKey, groupRows] of Object.entries(groupedRows.value)) {
      if (headersVisible.value) rows.push({ type: 'group', key: `group:${dateKey}`, dateKey })
      if (headersVisible.value && collapsedGroups.value.includes(dateKey)) continue
      rows.push(...groupRows)
    }
    return rows
  })

  const focusedRowKey = ref<string>()

  const focusedRow = computed(() =>
    navigableRows.value.find((row) => row.key === focusedRowKey.value),
  )

  const scrollRowIntoView = (key: string, ifHidden = false) => {
    if (isMobile.value) return
    nextTick(() => {
      const list = container.value
      const row = list?.querySelector(`[data-row-key="${key}"]`)
      if (!list || !row) return
      if (ifHidden && inView(row, list)) return
      row.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  const placeCursor = (key: string, ifHidden = false) => {
    focusedRowKey.value = key
    scrollRowIntoView(key, ifHidden)
  }

  const focusRowKey = (key: string) => {
    placeCursor(key)
    cursorShown.value = true
  }

  const focusRow = (row?: NavRow) => {
    if (row) focusRowKey(row.key)
  }

  const onListFocusIn = (event: FocusEvent) => {
    const target = event.target
    if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return
    const key = target.closest<HTMLElement>('[data-row-key]')?.dataset.rowKey
    if (!key) return
    focusedRowKey.value = key
    cursorShown.value = true
  }

  const cursorShown = ref(false)
  useEventListener(window, 'pointerdown', () => (cursorShown.value = false))

  const showCursor = () => (cursorShown.value = true)

  const cursorRowKey = computed(() => (cursorShown.value ? focusedRowKey.value : undefined))

  const rowForThread = (key?: string): NavRow | undefined => {
    if (!key) return

    const row = navigableRows.value.find(
      (row) =>
        (row.type === 'thread' && threadKey(row.thread) === key) ||
        (row.type === 'stack' && !row.expanded && row.threads.some((t) => threadKey(t) === key)),
    )
    if (row) return row

    const dateKey = collapsedGroups.value.find((group) => getGroupThreads(group)?.includes(key))
    return navigableRows.value.find((row) => row.key === `group:${dateKey}`)
  }

  const focusOnThread = (key?: string) => focusRow(rowForThread(key))

  const isOpenRow = (row: ListRow) =>
    row.type === 'thread' && threadKey(row.thread) === openThreadID() && !isMobile.value
  const rowClasses = (row: ListRow) => ({
    [OPEN_BAR_CLASS]: isOpenRow(row),
    [CURSOR_BAR_CLASS]: row.key === cursorRowKey.value && !isOpenRow(row),
    '!bg-surface-gray-1': isOpenRow(row),
    '!pl-10 sm:!pl-12': row.type === 'thread' && !!row.inStack,
  })

  const toggleStack = (row: StackRow) => {
    const ids = row.threads.map(threadKey)
    focusedRowKey.value = row.key
    if (!row.expanded) return ids.forEach((id) => expandedStacks.value.add(id))

    ids.forEach((id) => expandedStacks.value.delete(id))
    const open = openThreadID()
    if (open && ids.includes(open)) onOpenThreadHidden()
  }

  const toggleGroupCollapse = (key: string) => {
    const open = openThreadID()
    const foldsOpenThread =
      !!open &&
      !isLastGroup(key) &&
      !collapsedGroups.value.includes(key) &&
      !!getGroupThreads(key)?.includes(open)
    if (!open || foldsOpenThread) focusedRowKey.value = `group:${key}`
    if (isLastGroup(key)) return

    if (collapsedGroups.value.includes(key))
      return (collapsedGroups.value = collapsedGroups.value.filter((d) => d !== key))

    collapsedGroups.value.push(key)
    if (foldsOpenThread) onOpenThreadHidden()
  }

  const revealThread = (key: string) => {
    expandedStacks.value.add(key)

    setTimeout(() => {
      const row = rowForThread(key)
      if (row) placeCursor(row.key, true)
    })

    for (const group of collapsedGroups.value) {
      if (getGroupThreads(group)?.includes(key))
        return (collapsedGroups.value = collapsedGroups.value.filter((d) => d !== group))
    }
  }

  return {
    headersVisible,
    groupedThreads,
    getGroupThreads,
    isLastGroup,
    collapsedGroups,
    expandedStacks,
    groupedRows,
    visibleThreadCount,
    navigableRows,
    focusedRowKey,
    cursorRowKey,
    showCursor,
    onListFocusIn,
    focusedRow,
    focusRow,
    focusRowKey,
    rowClasses,
    rowForThread,
    focusOnThread,
    toggleStack,
    toggleGroupCollapse,
    revealThread,
  }
}
