<script setup lang="ts">
import { Button, TabButtons } from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { DocumentThread } from '@/apps/drive'
import { confirm, toast } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import CommentComposer from './CommentComposer.vue'
import { commentExcerpt, commentMenu } from './commentDetails'
import CommentDraftRow from './CommentDraftRow.vue'
import { fitsInComment } from './commentLength'
import { submitOnEnter } from './commentMentions'
import CommentThreadRow from './CommentThreadRow.vue'
import CommentThreadView from './CommentThreadView.vue'
import { useDriveGuestName } from './guestName'
import { confirmMentionAccess } from './mentionAccess'
import { DOCUMENT_ANCHOR, type CommentNoun, type ThreadPlaces } from './places'
import { useSeenThreads } from './seenThreads'
import { threadRows, type ThreadRow } from './threadRows'
import type { ShownDraft, useCommentDrafts } from './useCommentDrafts'
import type { ThreadActions } from './useThreadChanges'
import { fullName } from './useUsers'

type ThreadComment = DocumentThread['comments'][number]
type Filter = 'open' | 'mine' | 'resolved'
type Focusable = { focus(): void } | null

const RESOLVED_MESSAGE_MS = 5000

const props = defineProps<{
  threads: DocumentThread[]
  readAt: number | null
  node: string
  places: ThreadPlaces | null
  canComment: boolean
  canShare: boolean
  actions: ThreadActions
  drafts: ReturnType<typeof useCommentDrafts>
  noun: CommentNoun
  draftLabel?: string
}>()

const openThread = defineModel<string | null>('openThread', { default: null })
const litThread = defineModel<string | null>('litThread', { default: null })
const emit = defineEmits<{ sent: []; close: [] }>()

const filter = ref<Filter>('open')
const panel = ref<HTMLElement | null>(null)
const backButton = ref<{ $el: HTMLElement } | null>(null)
const documentBox = ref<Focusable>(null)
const draftBox = ref<Focusable>(null)
const isDocumentBoxFocused = ref(false)
const threadView = ref<InstanceType<typeof CommentThreadView> | null>(null)
const replyTexts = ref<Record<string, string>>({})
const editingComments = ref<Record<string, string | null>>({})
const editTexts = ref<Record<string, string>>({})
const changingThreads = new Set<string>()
let isSendingReply = false
let isMounted = false
const session = useSession()
const user = computed(() => session.user.value?.id)
const me = computed(() => ({
  user: user.value ?? 'Guest',
  name: session.user.value?.fullName ?? __('You'),
  image: session.user.value?.avatar ?? undefined,
}))
const { isUnread, markSeen } = useSeenThreads({
  user: user.value ?? 'Guest',
  node: props.node,
  threads: () => props.threads,
  readAt: () => props.readAt,
  openThread: () => openThread.value,
})

const guest = useDriveGuestName()

const rows = computed(() => threadRows(props.threads, props.places))
const rowsBy = computed(() => ({
  open: rows.value.filter(({ thread }) => !thread.resolved),
  mine: rows.value.filter(({ thread }) => !thread.resolved && isForMe(thread)),
  resolved: rows.value.filter(({ thread }) => thread.resolved),
}))
const shownRows = computed(() => rowsBy.value[filter.value])
const filters = computed(() => [
  { value: 'open', label: __('Open {0}', [rowsBy.value.open.length]) },
  { value: 'mine', label: __('For you {0}', [rowsBy.value.mine.length]) },
  { value: 'resolved', label: __('Resolved {0}', [rowsBy.value.resolved.length]) },
])
const openRow = computed(() => rows.value.find(({ thread }) => thread.name === openThread.value))
const openPosition = computed(() => {
  const index = shownRows.value.findIndex(({ thread }) => thread.name === openThread.value)
  return __('{0} of {1}', [index + 1, shownRows.value.length])
})
const boxDrafts = computed(() => props.drafts.drafts.value.filter((draft) => !draft.isSent))
const documentDraft = computed(() => boxDrafts.value.find(isOnDocument))
const textDrafts = computed(() => boxDrafts.value.filter((draft) => !isOnDocument(draft)))
const textDraft = computed(() => textDrafts.value.findLast((draft) => !draft.isHeld))
const heldDrafts = computed(() => {
  if (filter.value !== 'open') {
    return []
  }

  return textDrafts.value.filter((draft) => draft.isHeld)
})
const sentDrafts = computed(() => props.drafts.drafts.value.filter((draft) => draft.isSent))
const listedDrafts = computed(() => {
  if (filter.value !== 'open') {
    return []
  }

  return sentDrafts.value
})
const isEmpty = computed(
  () => !shownRows.value.length && !listedDrafts.value.length && !heldDrafts.value.length,
)
const emptyText = computed(() => {
  if (filter.value === 'mine') {
    return __('No open comments for you.')
  }

  if (filter.value === 'resolved') {
    return __('No resolved comments.')
  }

  if (!props.canComment) {
    return __('No open comments.')
  }

  if (props.drafts.isWholeDocumentOnly) {
    return __('No open comments. Add one below.')
  }

  if (props.noun === 'spreadsheet') {
    return __('No open comments. Select a cell and press Comment, or add one below.')
  }

  return __('No open comments. Select text and press Comment, or add one below.')
})
const documentText = computed({
  get: () => documentDraft.value?.text ?? '',
  set: (text: string) => {
    if (!documentDraft.value) {
      props.drafts.start(DOCUMENT_ANCHOR)
    }

    props.drafts.write(documentDraft.value!, text)
  },
})
const isAddingComment = computed(() => isDocumentBoxFocused.value || !!documentText.value.trim())
const draftBoxLabel = computed(() => props.draftLabel ?? __('Add a comment on the text'))
const replyText = computed({
  get: () => replyTexts.value[openThread.value ?? ''] ?? '',
  set: (text: string) => {
    if (openThread.value) {
      replyTexts.value[openThread.value] = text
    }
  },
})
const editingComment = computed({
  get: () => editingComments.value[openThread.value ?? ''] ?? null,
  set: (name: string | null) => {
    if (openThread.value) {
      editingComments.value[openThread.value] = name
    }
  },
})
const editText = computed({
  get: () => editTexts.value[openThread.value ?? ''] ?? '',
  set: (text: string) => {
    if (openThread.value) {
      editTexts.value[openThread.value] = text
    }
  },
})
const isDraftShown = computed(() => !!textDraft.value && props.canComment)
const isAside = computed(() => !!openRow.value || isDraftShown.value)
const isDraftBlank = computed(() => !textDraft.value?.text.trim())
const isDocumentBlank = computed(() => !documentText.value.trim())

function isForMe(thread: DocumentThread) {
  return thread.comments.some(
    (comment) => comment.author === user.value || comment.mentions?.includes(user.value ?? ''),
  )
}

async function openThreadView(thread: DocumentThread) {
  openThread.value = thread.name
  await nextTick()
  backButton.value?.$el.focus()
}

function goBack() {
  if (openRow.value) {
    void leaveThread()
  } else {
    void leaveDraft()
  }
}

async function leaveThread() {
  const left = openThread.value
  const isFocusInside = !!panel.value?.contains(document.activeElement)
  closeThread()
  await nextTick()
  if (!panel.value) {
    return
  }

  const items = Array.from(panel.value.querySelectorAll<HTMLElement>('li[data-thread]'))
  const item = items.find((element) => element.dataset.thread === left)
  item?.scrollIntoView({ block: 'nearest' })
  if (isFocusInside) {
    item?.querySelector('button')?.focus()
  }
}

function leaveOpenThread() {
  if (openThread.value) {
    void leaveThread()
  }
}

function closeThread() {
  openThread.value = null
}

function lightThread(thread: DocumentThread) {
  litThread.value = thread.name
}

function dimThread() {
  litThread.value = null
}

function filterHolding(thread: DocumentThread): Filter {
  if (thread.resolved) {
    return 'resolved'
  }

  if (filter.value === 'mine' && isForMe(thread)) {
    return 'mine'
  }

  return 'open'
}

function showOpenThread(name: string | null) {
  const row = rows.value.find(({ thread }) => thread.name === name)
  if (row) {
    filter.value = filterHolding(row.thread)
  }
}

function onThreadOpened(name: string | null) {
  showOpenThread(name)
  if (!name) {
    return
  }

  dimThread()
  if (documentDraft.value && !documentDraft.value.text.trim()) {
    props.drafts.discard(documentDraft.value)
  }
}

watch(openThread, onThreadOpened, { immediate: true })

watch(
  () => textDraft.value?.clientId,
  async (started, before) => {
    const isOpenedOnThread = !isMounted && !!openThread.value
    if (!started || started === before || isOpenedOnThread) {
      return
    }

    setAsideAllBut(started)
    closeThread()
    await nextTick()
    draftBox.value?.focus()
  },
  { immediate: true },
)

function setAsideAllBut(clientId: string) {
  const others = textDrafts.value.filter((draft) => !draft.isHeld && draft.clientId !== clientId)
  for (const draft of others) {
    if (draft.text.trim()) {
      props.drafts.hold(draft)
    } else {
      props.drafts.discard(draft)
    }
  }
}

function hasThread(shown: ThreadRow[], name: string | null) {
  return shown.some(({ thread }) => thread.name === name)
}

watch(shownRows, (shown, before) => {
  if (hasThread(before, openThread.value) && !hasThread(shown, openThread.value)) {
    closeThread()
  }
})

onMounted(() => {
  isMounted = true
})

onBeforeUnmount(() => {
  closeThread()
  dimThread()
})

async function canDiscard(text: string) {
  if (!text.trim()) {
    return true
  }

  return confirm({
    title: __('Discard comment?'),
    message: __("It hasn't been posted, and can't be brought back."),
    confirmLabel: __('Discard'),
    destructive: true,
  })
}

function isOnDocument(draft: ShownDraft) {
  return draft.anchor === DOCUMENT_ANCHOR
}

async function startDocumentComment() {
  closeThread()
  await leaveDraft()
  await nextTick()
  documentBox.value?.focus()
}

function writeDraft(draft: ShownDraft, text: string) {
  props.drafts.write(draft, text)
}

async function sendDraft(draft: ShownDraft, announce: () => void, afterSend = () => {}) {
  const isOnText = !isOnDocument(draft)
  const posting = props.drafts.post(draft, guest.take())
  afterSend()
  const thread = await posting
  if (thread) {
    if (isOnText && !openThread.value && !textDraft.value && !isAddingComment.value) {
      await showPostedThread(thread)
    }

    announce()
  }
}

async function showPostedThread(thread: string) {
  openThread.value = thread
  await nextTick()
  if (document.activeElement === document.body) {
    backButton.value?.$el.focus()
  }
}

async function postDraft(draft: ShownDraft | undefined) {
  const text = draft?.text.trim()
  if (!draft || !text) {
    return
  }

  const announce = fitsInComment(text) ? await mayMention(text) : null
  if (announce) {
    filter.value = 'open'
    await sendDraft(draft, announce, () => emit('sent'))
  }
}

async function retryDraft(draft: ShownDraft) {
  const announce = await mayMention(draft.text.trim())
  if (announce) {
    await sendDraft(draft, announce)
  }
}

async function discardDraft(draft: ShownDraft | undefined) {
  if (draft && (await canDiscard(draft.text))) {
    props.drafts.discard(draft)
  }
}

async function discardSentDraft(draft: ShownDraft) {
  const isConfirmed = await confirm({
    title: __('Discard this comment?'),
    message: __("It hasn't been posted, and can't be brought back."),
    confirmLabel: __('Discard'),
    destructive: true,
  })
  if (isConfirmed) {
    props.drafts.discard(draft)
  }
}

function blurActive() {
  if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur()
  }
}

async function discardDocumentDraft() {
  await discardDraft(documentDraft.value)
  blurActive()
}

async function leaveDraft() {
  const left = textDraft.value
  if (!left) {
    return
  }

  const written = textDrafts.value.filter((draft) => draft.text.trim())
  for (const draft of textDrafts.value.filter((shown) => !written.includes(shown))) {
    props.drafts.discard(draft)
  }

  for (const draft of written) {
    props.drafts.hold(draft)
  }

  if (written.length) {
    filter.value = 'open'
  }

  await nextTick()
  panel.value?.querySelector<HTMLElement>(`[data-draft="${left.clientId}"] button`)?.focus()
}

function openHeldDraft(draft: ShownDraft) {
  props.drafts.release(draft)
}

function mayMention(text: string, mentionedBefore?: string[]) {
  return confirmMentionAccess(props.node, text, {
    canShare: props.canShare,
    mentionedBefore,
    noun: props.noun,
  })
}

function typedSince(now: string, sent: string) {
  if (!now.startsWith(sent)) {
    return now
  }

  return now.slice(sent.length)
}

async function submitReply(thread: DocumentThread) {
  const typed = replyTexts.value[thread.name] ?? ''
  const text = typed.trim()
  if (!text || isSendingReply || !fitsInComment(text)) {
    return
  }

  isSendingReply = true
  const announce = await mayMention(text)
  isSendingReply = false
  if (!announce) {
    return
  }

  replyTexts.value[thread.name] = typedSince(replyTexts.value[thread.name] ?? '', typed)
  if (await props.actions.reply(thread.name, text, guest.take())) {
    announce()
  }
}

async function discardReply(thread: DocumentThread) {
  if (await canDiscard(replyTexts.value[thread.name] ?? '')) {
    replyTexts.value[thread.name] = ''
    blurActive()
  }
}

function offerUndoResolve(thread: DocumentThread) {
  toast.success(__('Comment resolved'), {
    duration: RESOLVED_MESSAGE_MS,
    action: { label: __('Undo'), onClick: () => void setResolved(thread.name, false) },
  })
}

async function setResolved(thread: string, isResolved: boolean) {
  const isChanged = await props.actions.resolve(thread, isResolved)
  if (isChanged) {
    await nextTick()
    markSeen(thread)
  }

  return isChanged
}

async function toggleResolved(thread: DocumentThread) {
  if (changingThreads.has(thread.name)) {
    return
  }

  const isResolving = !thread.resolved
  const isOpenBefore = openThread.value === thread.name
  changingThreads.add(thread.name)
  const isChanged = await setResolved(thread.name, isResolving)
  changingThreads.delete(thread.name)
  if (isChanged && isResolving) {
    offerUndoResolve(thread)
  } else if (!isChanged && isOpenBefore) {
    openThread.value ??= thread.name
  }
}

async function deleteComment(comment: ThreadComment) {
  const excerpt = commentExcerpt(comment.content, comment.mentions, fullName)
  const isConfirmed = await confirm({
    title: __('Delete this comment?'),
    message: __('“{0}” will be deleted. It can’t be brought back.', [excerpt]),
    confirmLabel: __('Delete'),
    destructive: true,
  })
  if (!isConfirmed) {
    return
  }

  const wasOpen = openThread.value
  const isRemoved = await props.actions.removeComment(comment.name)
  if (!isRemoved) {
    openThread.value ??= wasOpen
  }
}

function rowMenu(thread: DocumentThread) {
  const first = thread.comments[0]
  const rights = {
    canComment: props.canComment,
    canShare: props.canShare,
    user: user.value,
    isUnsent: props.actions.isUnsent,
  }
  return commentMenu(
    first,
    rights,
    () => editFromRow(thread, first),
    () => deleteComment(first),
  )
}

async function editFromRow(thread: DocumentThread, comment: ThreadComment) {
  openThread.value = thread.name
  await nextTick()
  await threadView.value?.startEdit(comment)
}

defineExpose({ startDocumentComment })
</script>

<template>
  <div ref="panel" class="flex h-full w-full flex-col md:w-80" @keydown.esc="leaveOpenThread">
    <template v-if="isAside">
      <div
        class="flex min-h-12 items-center gap-1 border-b pl-5 pr-4 md:min-h-0 md:border-b-0 md:px-4 md:pb-2 md:pt-4"
      >
        <Button
          ref="backButton"
          variant="ghost"
          icon-left="lucide-chevron-left"
          :label="__('All comments')"
          class="-ms-2 !gap-0.5 !text-sm !text-ink-gray-6"
          @click="goBack"
        />
        <span class="flex-1" />
        <Button
          variant="ghost"
          icon="lucide-x"
          :aria-label="__('Close panel')"
          class="-me-2"
          @click="emit('close')"
        />
      </div>
      <template v-if="openRow">
        <CommentThreadView
          :key="openRow.thread.name"
          ref="threadView"
          v-model:reply-text="replyText"
          v-model:editing-comment="editingComment"
          v-model:edit-text="editText"
          :row="openRow"
          :position="openPosition"
          :can-comment
          :can-share
          :actions
          :guest
          :me
          :may-mention="mayMention"
          @resolve="toggleResolved(openRow.thread)"
          @delete="deleteComment"
          @reply="submitReply(openRow.thread)"
          @discard-reply="discardReply(openRow.thread)"
        />
      </template>
      <template v-else-if="textDraft">
        <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
          <p
            v-if="drafts.quoteOf(textDraft.anchor)"
            class="mt-1 line-clamp-3 border-l-2 border-[color:var(--ink-amber-4)] pl-2 text-p-sm text-ink-gray-7"
          >
            {{ drafts.quoteOf(textDraft.anchor) }}
          </p>
        </div>
        <form
          :key="textDraft.clientId"
          class="border-t border-outline-gray-1 px-4 pb-3 pt-3"
          @submit.prevent="postDraft(textDraft)"
        >
          <CommentComposer
            ref="draftBox"
            :model-value="textDraft.text"
            :guest
            :me
            is-open
            :placeholder="__('Add a comment')"
            :aria-label="draftBoxLabel"
            @update:model-value="writeDraft(textDraft, $event)"
            @keydown.esc.stop.prevent="discardDraft(textDraft)"
            @keydown.enter="submitOnEnter($event, () => postDraft(textDraft))"
          >
            <div class="flex justify-end gap-2">
              <Button size="sm" :label="__('Discard')" @click="discardDraft(textDraft)" />
              <Button
                type="submit"
                size="sm"
                variant="solid"
                :disabled="isDraftBlank"
                :label="__('Comment')"
              />
            </div>
          </CommentComposer>
        </form>
      </template>
    </template>

    <template v-else>
      <div
        class="flex min-h-12 items-center justify-between border-b pl-7 pr-4 md:min-h-0 md:border-b-0 md:px-4 md:pb-3 md:pt-4"
      >
        <h2 class="text-lg-semibold md:text-base-medium md:text-ink-gray-8">
          {{ __('Comments') }}
        </h2>
        <Button
          variant="ghost"
          icon="lucide-x"
          :aria-label="__('Close panel')"
          class="-me-2"
          @click="emit('close')"
        />
      </div>
      <div class="px-4 pb-4 pt-1">
        <TabButtons
          :model-value="filter"
          :options="filters"
          fluid
          :aria-label="__('Show')"
          @update:model-value="
            (value) => {
              if (value === 'open' || value === 'mine' || value === 'resolved') filter = value
            }
          "
        />
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto pb-2">
        <p v-if="isEmpty" class="px-4 text-p-sm text-ink-gray-5">{{ emptyText }}</p>
        <ul>
          <CommentDraftRow
            v-for="draft in heldDrafts"
            :key="draft.clientId"
            :data-draft="draft.clientId"
            :draft
            :quote="drafts.quoteOf(draft.anchor)"
            is-held
            @open="openHeldDraft(draft)"
            @discard="discardDraft(draft)"
          />
          <CommentDraftRow
            v-for="draft in listedDrafts"
            :key="draft.clientId"
            :draft
            :quote="drafts.quoteOf(draft.anchor)"
            @retry="retryDraft(draft)"
            @discard="discardSentDraft(draft)"
          />
          <CommentThreadRow
            v-for="row in shownRows"
            :key="row.thread.name"
            :data-thread="row.thread.name"
            :row
            :is-unread="isUnread(row.thread)"
            :can-comment
            :menu="rowMenu(row.thread)"
            @open="openThreadView(row.thread)"
            @resolve="toggleResolved(row.thread)"
            @mouseenter="lightThread(row.thread)"
            @mouseleave="dimThread"
          />
        </ul>
      </div>
      <form
        v-if="canComment"
        class="border-t border-outline-gray-1 px-4 pb-3 pt-3"
        @submit.prevent="postDraft(documentDraft)"
      >
        <CommentComposer
          ref="documentBox"
          v-model="documentText"
          v-model:is-focused="isDocumentBoxFocused"
          :guest
          :me
          :is-open="isAddingComment"
          :placeholder="__('Add a comment')"
          :aria-label="__('Add a comment')"
          @keydown.esc.stop.prevent="discardDocumentDraft"
          @keydown.enter="submitOnEnter($event, () => postDraft(documentDraft))"
        >
          <div v-if="isAddingComment" class="flex justify-end gap-2">
            <Button size="sm" :label="__('Discard')" @click="discardDocumentDraft" />
            <Button
              type="submit"
              size="sm"
              variant="solid"
              :disabled="isDocumentBlank"
              :label="__('Comment')"
            />
          </div>
        </CommentComposer>
      </form>
    </template>
  </div>
</template>
