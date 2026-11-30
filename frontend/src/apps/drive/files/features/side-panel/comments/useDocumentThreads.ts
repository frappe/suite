import { useEventListener } from '@vueuse/core'
import { ref, shallowRef, watch } from 'vue'

import type { DocumentSession, DocumentThread } from '@/apps/drive'

const READ_LIMIT_MS = 10_000

export function useDocumentThreads(
  session: Pick<DocumentSession, 'comments'>,
  seesThreads: () => boolean = () => true,
  isOpen: () => boolean = () => false,
) {
  const threads = shallowRef<DocumentThread[]>([])
  const readAt = ref<number | null>(null)
  const reader = freshReader(async () => {
    if (!seesThreads()) {
      threads.value = []
      return
    }
    const sentAt = Date.now()
    threads.value = (await withinLimit(session.comments.list())).threads
    readAt.value = sentAt
  })
  useEventListener(window, 'focus', () => void reader.read())
  watch(
    [seesThreads, isOpen],
    ([sees, open], previous) => {
      if (!previous || sees !== previous[0] || (open && !previous[1])) {
        void reader.read()
      }
    },
    { immediate: true },
  )
  return { threads, readAt, refresh: reader.read }
}

function withinLimit<Answer>(read: Promise<Answer>) {
  let timer: ReturnType<typeof setTimeout>
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The threads took too long to read')), READ_LIMIT_MS)
  })
  return Promise.race([read, limit]).finally(() => clearTimeout(timer))
}

function freshReader(read: () => Promise<void>) {
  let reading: Promise<void> | null = null
  let isStale = false

  async function readUntilFresh() {
    do {
      isStale = false
      try {
        await read()
      } catch {}
    } while (isStale)
  }

  return {
    read() {
      if (!reading) {
        reading = readUntilFresh().finally(() => {
          reading = null
        })
      } else {
        isStale = true
      }

      return reading
    },
  }
}
