import { useDocumentVisibility, useEventListener } from '@vueuse/core'
import { ref, watch } from 'vue'

import type { DocumentThread } from '@/apps/drive'

interface SeenMarks {
  [thread: string]: SeenMark
}

interface SeenMark {
  mark: string
  at: number
}

interface SeenOptions {
  user: string
  node: string
  threads: () => DocumentThread[]
  readAt: () => number | null
  openThread: () => string | null
}

const PREFIX = 'suite:writer-seen-threads:'

export function readSeen(user: string, node: string): SeenMarks | null {
  try {
    return parseSeen(localStorage.getItem(keyOf(user, node)))
  } catch {
    return null
  }
}

function parseSeen(value: string | null): SeenMarks | null {
  let stored: unknown
  try {
    stored = JSON.parse(value ?? 'null')
  } catch {
    return null
  }

  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
    return null
  }

  const marks = Object.entries(stored).filter(([, mark]) => isSeenMark(mark))
  return Object.fromEntries(marks)
}

function isSeenMark(value: unknown): value is SeenMark {
  if (!value || typeof value !== 'object' || !('mark' in value) || !('at' in value)) {
    return false
  }

  const { mark, at } = value
  return typeof mark === 'string' && typeof at === 'number'
}

export function keepSeen(user: string, node: string, marks: SeenMarks) {
  try {
    localStorage.setItem(keyOf(user, node), JSON.stringify(marks))
  } catch {}
}

function keyOf(user: string, node: string) {
  return `${PREFIX}${user}:${node}`
}

export function threadMark(thread: DocumentThread) {
  const [latest = ''] = thread.comments
    .map((comment) => comment.modified ?? '')
    .sort()
    .reverse()
  return `${thread.comments.length}:${latest}:${thread.resolved}`
}

function marksOf(threads: DocumentThread[], at: number): SeenMarks {
  return Object.fromEntries(
    threads.map((thread) => [thread.name, { mark: threadMark(thread), at }]),
  )
}

function startingMarks(user: string, node: string, threads: DocumentThread[], at: number | null) {
  const kept = readSeen(user, node)
  if (kept || at === null) {
    return kept
  }

  const marks = marksOf(threads, at)
  keepSeen(user, node, marks)
  return marks
}

function later(mark: SeenMark, other: SeenMark | undefined) {
  if (other && other.at > mark.at) {
    return other
  }

  return mark
}

function merged(marks: SeenMarks, incoming: SeenMarks) {
  const kept = { ...marks }
  for (const [name, mark] of Object.entries(incoming)) {
    kept[name] = later(mark, kept[name])
  }

  return kept
}

function withSeen(marks: SeenMarks, threads: DocumentThread[], name: string | null, at: number) {
  const thread = threads.find((listed) => listed.name === name)
  if (!thread) {
    return marks
  }

  return { ...marks, [thread.name]: later({ mark: threadMark(thread), at }, marks[thread.name]) }
}

function followOtherTabs(key: string, follow: (marks: SeenMarks) => void) {
  useEventListener(window, 'storage', (event) => {
    if (event.key !== key) {
      return
    }

    const incoming = parseSeen(event.newValue)
    if (incoming) {
      follow(incoming)
    }
  })
}

function isUnreadIn(
  marks: SeenMarks | null,
  openThread: () => string | null,
  thread: DocumentThread,
) {
  if (!marks || thread.name === openThread()) {
    return false
  }

  return marks[thread.name]?.mark !== threadMark(thread)
}

export function useSeenThreads({ user, node, threads, readAt, openThread }: SeenOptions) {
  const marks = ref<SeenMarks | null>(null)
  const visibility = useDocumentVisibility()

  function markSeen(name: string | null) {
    const at = readAt()
    marks.value ??= startingMarks(user, node, threads(), at)
    if (!marks.value || at === null) {
      return
    }

    marks.value = withSeen(merged(marks.value, readSeen(user, node) ?? {}), threads(), name, at)
    keepSeen(user, node, marks.value)
  }

  watch(
    [threads, readAt, openThread, visibility],
    ([, , open]) => markSeen(visibility.value === 'visible' ? open : null),
    { immediate: true },
  )
  followOtherTabs(keyOf(user, node), (incoming) => {
    marks.value = merged(marks.value ?? {}, incoming)
  })

  function isUnread(thread: DocumentThread) {
    return isUnreadIn(marks.value, openThread, thread)
  }

  return { isUnread, markSeen }
}
