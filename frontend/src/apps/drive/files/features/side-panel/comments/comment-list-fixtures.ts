import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

import type { DocumentSession, DocumentThread } from '@/apps/drive'
import { translationPlugin } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { access, confirmed, errors, me, toasts, warnings } from './comment-list-fakes'
import CommentList from './CommentList.vue'
import type { FileNoun, ThreadPlace } from './places'
import type { ShownDraft, useCommentDrafts } from './useCommentDrafts'
import { useThreadChanges } from './useThreadChanges'

export const TODAY = new Date().toISOString()

export function comment(name: string, author: string, content: string) {
  return {
    name,
    author,
    author_name: null,
    person: { full_name: author },
    content,
    creation: TODAY,
  }
}

export const ON_TEXT = fromPartial<DocumentThread>({
  name: 'on-text',
  resolved: false,
  comments: [
    comment('c1', 'Asha Rao', 'Is this right?'),
    comment('c2', 'Ben Ito', 'Yes'),
    comment('c3', 'Asha Rao', 'Thanks'),
  ],
})

export const WHOLE = fromPartial<DocumentThread>({
  name: 'whole',
  resolved: false,
  comments: [comment('c4', 'Ben Ito', 'Looks good overall')],
})

export const DONE = fromPartial<DocumentThread>({
  name: 'done',
  resolved: true,
  comments: [comment('c5', 'Asha Rao', 'Fixed the title'), comment('c6', 'Ben Ito', 'Thanks')],
})

export const PLACES = new Map<string, ThreadPlace>([
  ['on-text', { kind: 'text', from: 5, to: 9, quote: 'the words' }],
  ['whole', { kind: 'document' }],
  ['done', { kind: 'deleted', quote: 'gone' }],
])

export let mounted: App | null = null

export function setMounted(app: App | null) {
  mounted = app
}

Element.prototype.scrollIntoView = () => {}

afterEach(() => {
  mounted?.unmount()
  document.body.replaceChildren()
  localStorage.clear()
  sessionStorage.clear()
  confirmed.asked = []
  confirmed.answer = true
  toasts.length = 0
  warnings.length = 0
  errors.length = 0
  me.id = 'Asha Rao'
  access.locked = []
  access.blocked = []
})

export function fakeDrafts(
  shown: Partial<ShownDraft>[] = [],
  answers: (string | null)[] = [],
  quotes: Record<string, string> = {},
) {
  function made(index: number, draft: Partial<ShownDraft>): ShownDraft {
    return {
      clientId: `draft-${index}`,
      anchor: 'on-some-text',
      text: '',
      isSent: false,
      isPosting: false,
      isHeld: false,
      ...draft,
    }
  }

  const drafts = ref<ShownDraft[]>(shown.map((draft, index) => made(index, draft)))
  const posted: string[] = []
  const list = {
    drafts,
    start: (anchor: string) => {
      drafts.value = [...drafts.value, made(drafts.value.length, { anchor })]
    },
    write: (draft: ShownDraft, text: string) => {
      draft.text = text
    },
    hold: (draft: ShownDraft) => {
      draft.isHeld = true
    },
    release: (draft: ShownDraft) => {
      draft.isHeld = false
    },
    discard: (draft: ShownDraft) => {
      drafts.value = drafts.value.filter((kept) => kept.clientId !== draft.clientId)
    },
    post: async (draft: ShownDraft) => {
      posted.push(draft.clientId)
      draft.isSent = true
      const thread = answers.shift() ?? null
      if (thread) {
        list.discard(draft)
      }

      return thread
    },
    quoteOf: (anchor: string) => quotes[anchor] ?? '',
    isWholeDocumentOnly: false,
  }
  return { posted, list: fromPartial<ReturnType<typeof useCommentDrafts>>(list) }
}

interface CommentListOptions {
  canComment?: boolean
  threads?: DocumentThread[]
  openThread?: string | null
  isRefusingResolve?: boolean
  isRefusingEdit?: boolean
  isRefusingRemove?: boolean
  refusedReplies?: number
  heldReplies?: Promise<void>
  canShare?: boolean
  drafts?: ReturnType<typeof fakeDrafts>['list']
  noun?: FileNoun
}

export function showList({
  canComment = true,
  threads = [ON_TEXT, WHOLE, DONE],
  openThread = null,
  isRefusingResolve = false,
  isRefusingEdit = false,
  isRefusingRemove = false,
  refusedReplies = 0,
  heldReplies = Promise.resolve(),
  canShare = true,
  drafts = fakeDrafts().list,
  noun = 'document',
}: CommentListOptions = {}) {
  const asked: string[] = []
  const replyIds: string[] = []
  let refusalsLeft = refusedReplies
  const opened: (string | null)[] = []
  const lit: (string | null)[] = []
  const sent: string[] = []
  const shown = ref(openThread)
  const listed = ref(threads)
  function open(name: string | null) {
    opened.push(name)
    shown.value = name
  }

  function record(change: string) {
    asked.push(change)
    return Promise.resolve(true)
  }

  function changeListed(change: (thread: DocumentThread) => DocumentThread) {
    listed.value = listed.value.map(change)
  }

  const comments = {
    reply: async (thread: string, text: string, _authorName?: string, clientId?: string) => {
      replyIds.push(clientId ?? '')
      await record(`reply ${thread} "${text}"`)
      await heldReplies
      refusalsLeft -= 1
      if (refusalsLeft >= 0) {
        throw new TransportError({
          type: 'ValidationError',
          message: 'The reply was refused.',
          status: 400,
        })
      }

      changeListed((listedThread) =>
        listedThread.name === thread
          ? {
              ...listedThread,
              comments: [
                ...listedThread.comments,
                fromPartial<DocumentThread['comments'][number]>(
                  comment(`reply-${replyIds.length}`, me.id, text),
                ),
              ],
            }
          : listedThread,
      )
    },
    resolve: async (thread: string, isResolved: boolean) => {
      await record(`resolve ${thread} ${isResolved}`)
      if (isRefusingResolve) {
        throw new TransportError({
          type: 'ValidationError',
          message: 'The thread was not changed.',
          status: 400,
        })
      }

      changeListed((listedThread) =>
        listedThread.name === thread ? { ...listedThread, resolved: isResolved } : listedThread,
      )
    },
    edit: async (name: string, text: string) => {
      await record(`edit ${name} "${text}"`)
      if (isRefusingEdit) {
        throw new TransportError({
          type: 'ValidationError',
          message: 'The comment was not saved.',
          status: 400,
        })
      }

      changeListed((listedThread) => ({
        ...listedThread,
        comments: listedThread.comments.map((listedComment) =>
          listedComment.name === name ? { ...listedComment, content: text } : listedComment,
        ),
      }))
    },
    remove: async (name: string) => {
      await record(`remove ${name}`)
      if (isRefusingRemove) {
        throw new TransportError({
          type: 'ValidationError',
          message: 'The comment was not deleted.',
          status: 400,
        })
      }

      changeListed((listedThread) => ({
        ...listedThread,
        comments: listedThread.comments.filter((listedComment) => listedComment.name !== name),
      }))
    },
  }
  const readAt = ref<number | null>(null)
  const { threads: shownThreads, actions } = useThreadChanges({
    session: fromPartial<Pick<DocumentSession, 'comments'>>({ comments }),
    readThreads: listed,
    readAt,
    refresh: async () => {
      readAt.value = Date.now()
    },
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(() =>
    h(CommentList, {
      threads: shownThreads.value,
      readAt: 1,
      node: 'doc-1',
      places: PLACES,
      canComment,
      canShare,
      actions,
      drafts,
      noun,
      openThread: shown.value,
      'onUpdate:openThread': open,
      'onUpdate:litThread': (name: string | null) => lit.push(name),
      onSent: () => sent.push('sent'),
    }),
  )
  app.use(translationPlugin).mount(host)
  mounted = app
  return { host, asked, opened, lit, listed, shown, replyIds, sent }
}

export function rows(host: Element) {
  return [...host.querySelectorAll('li:not([role="none"])')].map((row) => {
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    const pieces: string[] = []
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.closest('[role="menuitem"]')) {
        pieces.push(walker.currentNode.textContent?.trim() ?? '')
      }
    }

    return pieces.filter(Boolean).join(' ')
  })
}

export function buttonNamed(host: Element, name: string) {
  return [...host.querySelectorAll('button')].find((button) => button.textContent?.trim() === name)
}

export function pressedTab(host: Element) {
  return host.querySelector('button[aria-pressed="true"]')?.textContent?.trim()
}

export function labelled(host: Element, label: string) {
  return host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? undefined
}

export function rowButton(host: Element, text: string) {
  const row = [...host.querySelectorAll('li')].find((item) => item.textContent?.includes(text))
  return row!.querySelector<HTMLButtonElement>(':scope > button')!
}

export async function click(button: HTMLElement | undefined) {
  button!.click()
  await nextTick()
}

export async function settled() {
  await new Promise((resolve) => setTimeout(resolve))
  await nextTick()
}

export async function letHandlersAttach() {
  const calledAt = Date.now()
  while (Date.now() <= calledAt) {
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
}

export function openRows(host: Element) {
  return [...host.querySelectorAll<HTMLElement>('[data-open-thread]')].map(
    (view) => view.dataset.openThread ?? '',
  )
}

const LONGEST_CHARS = 32_767
const TOO_LONG_CHARS = 32_768
export const LONGEST = 'é'.repeat(LONGEST_CHARS) + 'x'
export const TOO_LONG = 'é'.repeat(TOO_LONG_CHARS)
export const TOO_LONG_MESSAGE = 'This comment is too long. Shorten it and try again.'
