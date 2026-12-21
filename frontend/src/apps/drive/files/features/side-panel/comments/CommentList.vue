<script setup lang="ts">
import { Button, Dropdown, TabButtons, TextInput, type DropdownOptions } from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { DocumentThread } from '@/apps/drive'
import { GUEST_NAME_LIMIT } from '@/apps/drive/client/guestName'
import DriveCommentAuthor from '@/apps/drive/files/features/CommentAuthor.vue'
import { agentAuthor } from '@/platform/collab/agentMark'
import { dayOrTime } from '@/platform/collab/versionDates'
import { confirm, toast } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import { commentExcerpt, isEdited, QUOTE_BAR } from './commentDetails'
import CommentDraftRow from './CommentDraftRow.vue'
import { submitOnEnter } from './commentMentions'
import CommentText from './CommentText.vue'
import { useDriveGuestName } from './guestName'
import { confirmMentionAccess } from './mentionAccess'
import MentionTextarea from './MentionTextarea.vue'
import PersonAvatar from './PersonAvatar.vue'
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
const MAX_COMMENT_BYTES = 65_535
const BOX_TOP = { marginTop: '7px' }
const FLAT_BOX = { minHeight: 0 }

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
const rowItems = ref<HTMLElement[]>([])
const backButton = ref<{ $el: HTMLElement } | null>(null)
const documentBox = ref<Focusable>(null)
const draftBox = ref<Focusable>(null)
const isDocumentBoxFocused = ref(false)
const isReplyBoxFocused = ref(false)
const replyTexts = ref<Record<string, string>>({})
const changingThreads = new Set<string>()
let isSendingReply = false
let isMounted = false
const editingComment = ref<string | null>(null)
const editText = ref('')
const editBoxes = ref<{ focus(): void }[]>([])
const menuComment = ref<string | null>(null)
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

const {
  shown: showGuestName,
  text: guestName,
  atLimit: guestNameAtLimit,
  maxLength: guestNameMaxLength,
  take: takeGuestName,
} = useDriveGuestName()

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
const textDraft = computed(() => boxDrafts.value.findLast((draft) => !isOnDocument(draft)))
const sentDrafts = computed(() => props.drafts.drafts.value.filter((draft) => draft.isSent))
const listedDrafts = computed(() => (filter.value === 'open' ? sentDrafts.value : []))
const isEmpty = computed(() => !shownRows.value.length && !listedDrafts.value.length)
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
const hasReplyText = computed(() => !!replyText.value.trim())
const isReplying = computed(() => isReplyBoxFocused.value || hasReplyText.value)
const isEditBlank = computed(() => !editText.value.trim())
const guestNameHint = computed(() => {
  if (guestNameAtLimit.value) {
    return __('Names can have up to {0} characters.', [GUEST_NAME_LIMIT])
  }

  return __('Optional. Shown with your comments.')
})

function isForMe(thread: DocumentThread) {
  return thread.comments.some(
    (comment) => comment.author === user.value || comment.mentions?.includes(user.value ?? ''),
  )
}

function canReply(thread: DocumentThread) {
  return !thread.resolved && props.canComment
}

async function openThreadView(thread: DocumentThread) {
  openThread.value = thread.name
  await nextTick()
  backButton.value?.$el.focus()
}

async function leaveThread() {
  const left = openThread.value
  closeThread()
  await nextTick()
  const item = rowItems.value.find((element) => element.dataset.thread === left)
  item?.scrollIntoView({ block: 'nearest' })
  item?.querySelector('button')?.focus()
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

watch(openThread, showOpenThread, { immediate: true })

watch(openThread, (name) => {
  if (name && documentDraft.value && !documentDraft.value.text.trim()) {
    props.drafts.discard(documentDraft.value)
  }
})

watch(
  () => textDraft.value?.clientId,
  async (started, before) => {
    const isOpenedOnThread = !isMounted && !!openThread.value
    if (!started || started === before || isOpenedOnThread) {
      return
    }

    closeThread()
    await nextTick()
    draftBox.value?.focus()
  },
  { immediate: true },
)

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
  await nextTick()
  documentBox.value?.focus()
}

function writeDraft(draft: ShownDraft, text: string) {
  props.drafts.write(draft, text)
}

function fitsInComment(text: string) {
  const isFitting = new TextEncoder().encode(text).length <= MAX_COMMENT_BYTES
  if (!isFitting) {
    toast.error(__('This comment is too long. Shorten it and try again.'))
  }

  return isFitting
}

async function sendDraft(draft: ShownDraft, announce: () => void, afterSend = () => {}) {
  const isOnText = !isOnDocument(draft)
  const posting = props.drafts.post(draft, takeGuestName())
  afterSend()
  const thread = await posting
  if (thread) {
    if (isOnText) {
      openThread.value ??= thread
    }

    announce()
  }
}

async function postDraft(draft: ShownDraft | undefined) {
  const text = draft?.text.trim()
  if (!draft || !text) {
    return
  }

  const announce = fitsInComment(text) ? await mayMention(text) : null
  if (announce) {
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
  await discardDraft(textDraft.value)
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
  if (await props.actions.reply(thread.name, text, takeGuestName())) {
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
  const wasOpen = openThread.value === thread.name
  changingThreads.add(thread.name)
  const isChanged = await setResolved(thread.name, isResolving)
  changingThreads.delete(thread.name)
  if (isChanged && isResolving) {
    offerUndoResolve(thread)
  } else if (!isChanged && wasOpen) {
    openThread.value ??= thread.name
  }
}

function resolveLabel(thread: DocumentThread) {
  if (thread.resolved) {
    return __('Reopen')
  }

  return __('Resolve')
}

function resolveIcon(thread: DocumentThread) {
  if (thread.resolved) {
    return 'lucide-rotate-ccw'
  }

  return 'lucide-check'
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

function canChange(comment: ThreadComment) {
  if (!props.canComment) {
    return false
  }

  return !!user.value && user.value !== 'Guest' && comment.author === user.value
}

function isEditing(comment: ThreadComment) {
  return editingComment.value === comment.name
}

function hasMenu(comment: ThreadComment) {
  return canChange(comment) && !isEditing(comment) && !props.actions.isUnsent(comment.name)
}

function menuClass(comment: ThreadComment) {
  if (menuComment.value === comment.name) {
    return ''
  }

  return 'invisible group-hover/comment:visible group-focus-within/comment:visible [@media(hover:none)]:visible'
}

function noteMenu(comment: ThreadComment, isMenuOpen: boolean) {
  if (isMenuOpen) {
    menuComment.value = comment.name
  } else if (menuComment.value === comment.name) {
    menuComment.value = null
  }
}

function commentActions(thread: DocumentThread, comment: ThreadComment): DropdownOptions {
  return [
    { label: __('Edit'), icon: 'lucide-pencil', onClick: () => startEdit(thread, comment) },
    { label: __('Delete'), icon: 'lucide-trash-2', onClick: () => deleteComment(comment) },
  ]
}

async function startEdit(thread: DocumentThread, comment: ThreadComment) {
  menuComment.value = null
  openThread.value = thread.name
  editingComment.value = comment.name
  editText.value = comment.content
  await nextTick()
  editBoxes.value[0]?.focus()
}

function stopEdit() {
  editingComment.value = null
  editText.value = ''
}

async function saveEdit(comment: ThreadComment) {
  const text = editText.value.trim()
  if (text === comment.content) {
    stopEdit()
    return
  }

  const announce = fitsInComment(text) ? await mayMention(text, comment.mentions) : null
  if (!announce) {
    return
  }

  stopEdit()
  if (await props.actions.editComment(comment.name, text)) {
    announce()
  } else if (!editingComment.value) {
    editingComment.value = comment.name
    editText.value = text
    await nextTick()
    editBoxes.value[0]?.focus()
  }
}

function isListed(name: string) {
  return props.threads.some((thread) => thread.comments.some((comment) => comment.name === name))
}

function dropDeletedEdit() {
  if (!editingComment.value || isListed(editingComment.value)) {
    return
  }

  stopEdit()
  toast.warning(__("This comment was deleted, so your edit wasn't saved"))
}

watch(() => props.threads, dropDeletedEdit)

function authorImage(comment: ThreadComment) {
  if (comment.author_name?.trim()) {
    return undefined
  }

  return comment.person?.user_image ?? undefined
}

function authorLabel(comment: ThreadComment) {
  return comment.author_name?.trim() || comment.person?.full_name || comment.author || 'Someone'
}

function authorText(comment: ThreadComment) {
  return agentAuthor(authorLabel(comment), comment.agent)
}

function commentTime(comment: ThreadComment) {
  if (isEdited(comment)) {
    return `${dayOrTime(comment)} ${__('(edited)')}`
  }

  return dayOrTime(comment)
}

function firstComment(thread: DocumentThread) {
  return thread.comments[0]
}

function resolvedLabel(thread: DocumentThread) {
  if (!thread.resolved_by) {
    return __('Resolved')
  }

  const when = thread.resolved_at ? ` · ${dayOrTime({ creation: thread.resolved_at })}` : ''
  return __('Resolved by {0}', [fullName(thread.resolved_by)]) + when
}

function lastComment(thread: DocumentThread) {
  return thread.comments.at(-1)!
}

function replies(thread: DocumentThread) {
  return thread.comments.slice(1)
}

function repliers(thread: DocumentThread) {
  const seen = new Map<string, ThreadComment>()
  for (const reply of replies(thread)) {
    const key = reply.author_name?.trim() || reply.author || ''
    if (!seen.has(key)) {
      seen.set(key, reply)
    }
  }

  return [...seen.values()].slice(0, 3)
}

function repliesLabel(thread: DocumentThread) {
  const count = replies(thread).length
  if (count === 1) {
    return __('1 reply')
  }

  return __('{0} replies', [count])
}

function commentClass(thread: DocumentThread) {
  return isUnread(thread) ? 'text-ink-gray-9' : 'text-ink-gray-7'
}

defineExpose({ startDocumentComment })
</script>

<template>
  <div class="flex h-full w-full flex-col md:w-80" @keydown.esc="closeThread">
    <template v-if="openRow">
      <div
        class="flex min-h-12 items-center gap-1 border-b pl-5 pr-4 md:min-h-0 md:border-b-0 md:px-4 md:pb-2 md:pt-4"
      >
        <Button
          ref="backButton"
          variant="ghost"
          icon-left="lucide-chevron-left"
          :label="__('All comments')"
          class="-ms-2 !gap-0.5 !text-sm !text-ink-gray-6"
          @click="leaveThread"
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
      <div :data-open-thread="openRow.thread.name" class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <p v-if="openRow.where" class="truncate pt-1 text-xs text-ink-gray-5">
          {{ openRow.where }}
        </p>
        <p
          v-if="openRow.quote"
          class="line-clamp-3 text-p-sm text-ink-gray-7"
          :class="openRow.where ? 'mt-1.5' : 'mt-1'"
          :style="QUOTE_BAR"
        >
          {{ openRow.quote }}
        </p>
        <ol class="space-y-5" :class="openRow.quote || openRow.where ? 'mt-5' : 'pt-1'">
          <li v-for="comment in openRow.thread.comments" :key="comment.name" class="group/comment">
            <p class="flex min-h-5 items-center gap-2">
              <PersonAvatar
                :user="comment.author"
                :name="authorLabel(comment)"
                :image="authorImage(comment)"
                size="xs"
              />
              <span class="min-w-0 truncate text-sm-medium text-ink-gray-8">
                <DriveCommentAuthor :author="comment.author" :author-name="comment.author_name">{{
                  authorText(comment)
                }}</DriveCommentAuthor>
              </span>
              <span class="shrink-0 text-xs text-ink-gray-5">{{ commentTime(comment) }}</span>
              <span v-if="hasMenu(comment)" class="-my-1 ml-auto" :class="menuClass(comment)">
                <Dropdown
                  :options="commentActions(openRow.thread, comment)"
                  align="end"
                  @update:open="noteMenu(comment, $event)"
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="lucide-ellipsis"
                    :aria-label="__('More comment actions')"
                  />
                </Dropdown>
              </span>
            </p>
            <form
              v-if="isEditing(comment)"
              class="mt-1.5 space-y-2"
              @submit.prevent="saveEdit(comment)"
            >
              <MentionTextarea
                ref="editBoxes"
                v-model="editText"
                :mentions="comment.mentions"
                :rows="2"
                :aria-label="__('Edit comment')"
                @keydown.esc.stop.prevent="stopEdit"
                @keydown.enter="submitOnEnter($event, () => isEditBlank || saveEdit(comment))"
              />
              <div class="flex justify-end gap-2">
                <Button size="sm" :label="__('Cancel')" @click="stopEdit" />
                <Button
                  type="submit"
                  size="sm"
                  variant="solid"
                  :label="__('Save')"
                  :disabled="isEditBlank"
                />
              </div>
            </form>
            <p v-else class="mt-1.5 whitespace-pre-wrap text-p-sm text-ink-gray-8">
              <CommentText :content="comment.content" :mentions="comment.mentions" />
            </p>
            <p
              v-if="actions.isNotSent(comment.name)"
              class="mt-1 flex items-center gap-1.5 text-xs text-ink-gray-5"
            >
              {{ __('Not sent') }}
              <button
                type="button"
                class="text-ink-gray-8 hover:underline"
                @click="actions.retryReply(comment.name)"
              >
                {{ __('Retry') }}
              </button>
              <button
                type="button"
                class="text-ink-gray-8 hover:underline"
                @click="actions.discardReply(comment.name)"
              >
                {{ __('Discard') }}
              </button>
            </p>
          </li>
        </ol>
        <p v-if="openRow.thread.resolved" class="mt-5 text-xs text-ink-gray-5">
          {{ resolvedLabel(openRow.thread) }}
        </p>
      </div>
      <form
        class="border-t border-outline-gray-1 px-4 pb-3 pt-3"
        @submit.prevent="submitReply(openRow.thread)"
      >
        <TextInput
          v-if="showGuestName && canReply(openRow.thread)"
          v-model="guestName"
          class="pb-3"
          :label="__('Your name')"
          :placeholder="__('Guest')"
          autocomplete="name"
          :maxlength="guestNameMaxLength"
          :description="guestNameHint"
        />
        <div v-if="canReply(openRow.thread)" class="flex gap-2 pb-2">
          <PersonAvatar v-bind="me" class="shrink-0" :style="BOX_TOP" />
          <div class="min-w-0 flex-1">
            <MentionTextarea
              v-model="replyText"
              :rows="isReplying ? 2 : 1"
              :style="isReplying ? undefined : FLAT_BOX"
              :placeholder="__('Reply')"
              :aria-label="__('Reply')"
              @focus="isReplyBoxFocused = true"
              @blur="isReplyBoxFocused = false"
              @keydown.enter="submitOnEnter($event, () => submitReply(openRow!.thread))"
            />
          </div>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs tabular-nums text-ink-gray-5">{{ openPosition }}</span>
          <template v-if="isReplying">
            <Button
              size="sm"
              :label="__('Discard')"
              class="ms-auto"
              @click="discardReply(openRow.thread)"
            />
            <Button
              type="submit"
              size="sm"
              variant="solid"
              :disabled="!hasReplyText"
              :label="__('Reply')"
            />
          </template>
          <Button
            v-else-if="canComment"
            size="sm"
            variant="subtle"
            :icon-left="resolveIcon(openRow.thread)"
            :label="resolveLabel(openRow.thread)"
            class="ms-auto"
            @click="toggleResolved(openRow.thread)"
          />
        </div>
      </form>
    </template>

    <template v-else-if="textDraft && canComment">
      <div
        class="flex min-h-12 items-center gap-1 border-b pl-5 pr-4 md:min-h-0 md:border-b-0 md:px-4 md:pb-2 md:pt-4"
      >
        <Button
          variant="ghost"
          icon-left="lucide-chevron-left"
          :label="__('All comments')"
          class="-ms-2 !gap-0.5 !text-sm !text-ink-gray-6"
          @click="leaveDraft"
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
      <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <p
          v-if="drafts.quoteOf(textDraft.anchor)"
          class="mt-1 line-clamp-3 text-p-sm text-ink-gray-7"
          :style="QUOTE_BAR"
        >
          {{ drafts.quoteOf(textDraft.anchor) }}
        </p>
      </div>
      <form
        :key="textDraft.clientId"
        class="border-t border-outline-gray-1 px-4 pb-3 pt-3"
        @submit.prevent="postDraft(textDraft)"
      >
        <TextInput
          v-if="showGuestName"
          v-model="guestName"
          class="pb-3"
          :label="__('Your name')"
          :placeholder="__('Guest')"
          autocomplete="name"
          :maxlength="guestNameMaxLength"
          :description="guestNameHint"
        />
        <div class="flex gap-2">
          <PersonAvatar v-bind="me" class="shrink-0" :style="BOX_TOP" />
          <div class="min-w-0 flex-1 space-y-2">
            <MentionTextarea
              ref="draftBox"
              :model-value="textDraft.text"
              :rows="2"
              :placeholder="__('Add a comment')"
              :aria-label="draftBoxLabel"
              @update:model-value="writeDraft(textDraft, $event)"
              @keydown.esc.stop.prevent="discardDraft(textDraft)"
              @keydown.enter="submitOnEnter($event, () => postDraft(textDraft))"
            />
            <div class="flex justify-end gap-2">
              <Button size="sm" :label="__('Discard')" @click="discardDraft(textDraft)" />
              <Button
                type="submit"
                size="sm"
                variant="solid"
                :disabled="!textDraft.text.trim()"
                :label="__('Comment')"
              />
            </div>
          </div>
        </div>
      </form>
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
        <TabButtons v-model="filter" :options="filters" fluid :aria-label="__('Show')" />
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto pb-2">
        <p v-if="isEmpty" class="px-4 text-p-sm text-ink-gray-5">{{ emptyText }}</p>
        <ul>
          <CommentDraftRow
            v-for="draft in listedDrafts"
            :key="draft.clientId"
            :draft
            :quote="drafts.quoteOf(draft.anchor)"
            @retry="retryDraft(draft)"
            @discard="discardSentDraft(draft)"
          />
          <li
            v-for="row in shownRows"
            :key="row.thread.name"
            ref="rowItems"
            :data-thread="row.thread.name"
            class="group relative border-b border-outline-gray-1 hover:bg-surface-gray-1"
            @mouseenter="lightThread(row.thread)"
            @mouseleave="dimThread"
          >
            <button
              type="button"
              class="flex w-full gap-2 px-4 py-3 text-left"
              @click="openThreadView(row.thread)"
            >
              <span class="relative shrink-0">
                <span
                  v-if="isUnread(row.thread)"
                  class="absolute top-2 size-1.5 rounded-full bg-surface-blue-7"
                  style="left: -9px"
                  aria-hidden="true"
                />
                <PersonAvatar
                  :user="firstComment(row.thread).author"
                  :name="authorLabel(firstComment(row.thread))"
                  :image="authorImage(firstComment(row.thread))"
                />
              </span>
              <span class="min-w-0 flex-1 space-y-1">
                <span class="flex items-baseline gap-1.5 pr-14">
                  <span class="min-w-0 truncate text-sm-medium text-ink-gray-8">
                    <DriveCommentAuthor
                      :author="firstComment(row.thread).author"
                      :author-name="firstComment(row.thread).author_name"
                      >{{ authorText(firstComment(row.thread)) }}</DriveCommentAuthor
                    >
                  </span>
                  <span class="shrink-0 text-xs text-ink-gray-5">
                    {{ commentTime(firstComment(row.thread)) }}
                  </span>
                  <span v-if="isUnread(row.thread)" class="sr-only">{{ __('Unread') }}</span>
                </span>
                <span
                  v-if="row.quote || row.where"
                  class="flex gap-1.5 text-sm text-ink-gray-7"
                  :style="QUOTE_BAR"
                >
                  <span class="truncate">{{ row.quote }}</span>
                  <span v-if="row.where" class="shrink-0 text-xs leading-5 text-ink-gray-5">
                    {{ row.where }}
                  </span>
                </span>
                <span class="line-clamp-2 text-p-sm" :class="commentClass(row.thread)">
                  <CommentText
                    :content="firstComment(row.thread).content"
                    :mentions="firstComment(row.thread).mentions"
                  />
                </span>
                <span
                  v-if="replies(row.thread).length"
                  class="flex items-center gap-1.5 pt-0.5 text-xs text-ink-gray-5"
                >
                  <span class="flex">
                    <PersonAvatar
                      v-for="reply in repliers(row.thread)"
                      :key="reply.name"
                      :user="reply.author"
                      :name="authorLabel(reply)"
                      :image="authorImage(reply)"
                      size="xs"
                      class="ring-1 ring-white"
                    />
                  </span>
                  {{ repliesLabel(row.thread) }} · {{ dayOrTime(lastComment(row.thread)) }}
                </span>
              </span>
            </button>
            <div
              v-if="canComment"
              class="invisible absolute right-2 top-1.5 flex items-center group-focus-within:visible group-hover:visible"
            >
              <Dropdown
                v-if="hasMenu(firstComment(row.thread))"
                :options="commentActions(row.thread, firstComment(row.thread))"
                align="end"
              >
                <Button
                  size="sm"
                  variant="ghost"
                  icon="lucide-ellipsis"
                  :aria-label="__('More comment actions')"
                />
              </Dropdown>
              <Button
                size="sm"
                variant="ghost"
                :icon="resolveIcon(row.thread)"
                :aria-label="resolveLabel(row.thread)"
                :tooltip="resolveLabel(row.thread)"
                @click="toggleResolved(row.thread)"
              />
            </div>
          </li>
        </ul>
      </div>
      <form
        v-if="canComment"
        class="border-t border-outline-gray-1 pt-3"
        @submit.prevent="postDraft(documentDraft)"
      >
        <TextInput
          v-if="showGuestName"
          v-model="guestName"
          class="px-4 pb-3"
          :label="__('Your name')"
          :placeholder="__('Guest')"
          autocomplete="name"
          :maxlength="guestNameMaxLength"
          :description="guestNameHint"
        />
        <div class="flex gap-2 px-4 pb-3">
          <PersonAvatar v-bind="me" class="shrink-0" :style="BOX_TOP" />
          <div class="min-w-0 flex-1 space-y-2">
            <MentionTextarea
              ref="documentBox"
              v-model="documentText"
              :rows="isAddingComment ? 2 : 1"
              :style="isAddingComment ? undefined : FLAT_BOX"
              :placeholder="__('Add a comment')"
              :aria-label="__('Add a comment')"
              @focus="isDocumentBoxFocused = true"
              @blur="isDocumentBoxFocused = false"
              @keydown.esc.stop.prevent="discardDocumentDraft"
              @keydown.enter="submitOnEnter($event, () => postDraft(documentDraft))"
            />
            <div v-if="isAddingComment" class="flex justify-end gap-2">
              <Button size="sm" :label="__('Discard')" @click="discardDocumentDraft" />
              <Button
                type="submit"
                size="sm"
                variant="solid"
                :disabled="!documentText.trim()"
                :label="__('Comment')"
              />
            </div>
          </div>
        </div>
      </form>
    </template>
  </div>
</template>
