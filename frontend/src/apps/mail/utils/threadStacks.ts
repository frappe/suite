import type { Thread } from '@/apps/mail/types'
import dayjs from '@/apps/mail/utils/dayjs'

const MIN_STACK_SIZE = 3

export const stackKeyOf = (thread: Thread): string | null => {
  if (thread.pinned || thread.returned) return null

  const sender = thread.lone_sender
  if (!sender) return null

  const day = dayjs(thread.received_at).format('YYYY-MM-DD')
  return `${thread.account ?? ''}|${day}|${sender}`
}

interface ThreadRow {
  type: 'thread'
  key: string
  thread: Thread
  inStack?: boolean
}

export interface StackRow {
  type: 'stack'
  key: string
  threads: Thread[]
  expanded: boolean
}

export type ListRow = ThreadRow | StackRow

export const buildListRows = (
  threads: Thread[],
  options: {
    rowKey: (thread: Thread) => string
    isExpanded: (run: Thread[]) => boolean
    enabled?: boolean
  },
): ListRow[] => {
  const { rowKey, isExpanded, enabled = true } = options
  const rows: ListRow[] = []

  const pushThreads = (run: Thread[], inStack = false) => {
    for (const thread of run) rows.push({ type: 'thread', key: rowKey(thread), thread, inStack })
  }

  const flush = (run: Thread[]) => {
    if (!run.length) return

    if (!enabled || run.length < MIN_STACK_SIZE) return pushThreads(run)

    const expanded = isExpanded(run)
    rows.push({ type: 'stack', key: `stack:${rowKey(run[0])}`, threads: run, expanded })
    if (expanded) pushThreads(run, true)
  }

  let run: Thread[] = []
  let runKey: string | null = null

  for (const thread of threads) {
    const key = stackKeyOf(thread)
    if (key && key === runKey) {
      run.push(thread)
      continue
    }

    flush(run)
    run = [thread]
    runKey = key
  }
  flush(run)

  return rows
}
