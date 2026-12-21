<script setup lang="ts">
import { Button, Dropdown, TextInput, type DropdownOptions } from 'frappe-ui'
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
import CommentDraftCard from './CommentDraftCard.vue'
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
interface ShownItem {
  key: string
  row: ThreadRow | null
}

const RESOLVED_MESSAGE_MS = 5000
const RESOLVED_LINE = 'resolved-line'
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

const isResolvedShown = ref(false)
const rowItems = ref<HTMLElement[]>([])
const backButton = ref<{ $el: HTMLElement } | null>(null)
const documentCard = ref<{ focus(): void } | null>(null)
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
const openRows = computed(() => rows.value.filter(({ thread }) => !thread.resolved))
const resolvedRows = computed(() => rows.value.filter(({ thread }) => thread.resolved))
const shownResolvedRows = computed(() => {
  if (!isResolvedShown.value) {
    return []
  }

  return resolvedRows.value
})
const shownItems = computed(() => {
  const items: ShownItem[] = openRows.value.map((row) => ({ key: row.thread.name, row }))
  if (resolvedRows.value.length) {
    items.push({ key: RESOLVED_LINE, row: null })
  }

  for (const row of shownResolvedRows.value) {
    items.push({ key: row.thread.name, row })
  }

  return items
})
const openRow = computed(() => rows.value.find(({ thread }) => thread.name === openThread.value))
const openPosition = computed(() => {
  const shown = openRow.value?.thread.resolved ? resolvedRows.value : openRows.value
  const index = shown.findIndex(({ thread }) => thread.name === openThread.value)
  return __('{0} of {1}', [index + 1, shown.length])
})
const boxDrafts = computed(() => props.drafts.drafts.value.filter((draft) => !draft.isSent))
const documentDraft = computed(() => boxDrafts.value.find(isOnDocument))
const textDrafts = computed(() => boxDrafts.value.filter((draft) => !isOnDocument(draft)))
const sentDrafts = computed(() => props.drafts.drafts.value.filter((draft) => draft.isSent))
const hasShownDrafts = computed(() => !!props.drafts.drafts.value.length)
const isEmpty = computed(() => !openRows.value.length && !hasShownDrafts.value)
const emptyText = computed(() => {
  if (!props.canComment) {
    return 'No open comments.'
  }

  if (props.drafts.isWholeDocumentOnly) {
    return 'No open comments. Add one above.'
  }

  if (props.noun === 'spreadsheet') {
    return __('No open comments. Select a cell and press Comment, or add one above.')
  }

  return 'No open comments. Select text and press Comment, or add one above.'
})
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
    return `Names can have up to ${GUEST_NAME_LIMIT} characters.`
  }

  return 'Optional. Shown with your comments.'
})

function canReply(thread: DocumentThread) {
  return !thread.resolved && props.canComment
}

function toggleResolvedShown() {
  isResolvedShown.value = !isResolvedShown.value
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

function showOpenThread(name: string | null) {
  const row = rows.value.find(({ thread }) => thread.name === name)
  if (row?.thread.resolved) {
    isResolvedShown.value = true
  }
}

watch(openThread, showOpenThread, { immediate: true })

watch(openThread, (name) => {
  if (name && documentDraft.value && !documentDraft.value.text.trim()) {
    props.drafts.discard(documentDraft.value)
  }
})

watch(
  () => textDrafts.value.at(-1)?.clientId,
  (started, before) => {
    const isOpenedOnThread = !isMounted && !!openThread.value
    if (started && started !== before && !isOpenedOnThread) {
      closeThread()
    }
  },
  { immediate: true },
)

function hasThread(shown: ThreadRow[], name: string | null) {
  return shown.some(({ thread }) => thread.name === name)
}

watch([openRows, shownResolvedRows], (shown, before) => {
  if (
    shown.some(
      (part, index) =>
        hasThread(before[index], openThread.value) && !hasThread(part, openThread.value),
    )
  ) {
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
  if (!documentDraft.value) {
    props.drafts.start(DOCUMENT_ANCHOR)
  }

  await nextTick()
  documentCard.value?.focus()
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
  const posting = props.drafts.post(draft, takeGuestName())
  afterSend()
  const thread = await posting
  if (thread) {
    openThread.value ??= thread
    announce()
  }
}

async function postDraft(draft: ShownDraft) {
  const text = draft.text.trim()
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

async function discardDraft(draft: ShownDraft) {
  if (await canDiscard(draft.text)) {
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

function replies(thread: DocumentThread) {
  return thread.comments.slice(1)
}

function repliesLabel(thread: DocumentThread) {
  const count = replies(thread).length
  if (count === 1) {
    return '1 reply'
  }

  return `${count} replies`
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
      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4">
        <template v-if="canComment">
          <TextInput
            v-if="showGuestName"
            v-model="guestName"
            :label="__('Your name')"
            :placeholder="__('Guest')"
            autocomplete="name"
            :maxlength="guestNameMaxLength"
            :description="guestNameHint"
          />
          <CommentDraftCard
            v-if="documentDraft"
            ref="documentCard"
            :key="documentDraft.clientId"
            :draft="documentDraft"
            :quote="drafts.quoteOf(documentDraft.anchor)"
            @write="writeDraft(documentDraft, $event)"
            @post="postDraft(documentDraft)"
            @discard="discardDraft(documentDraft)"
          />
          <button
            v-else
            type="button"
            class="block w-full rounded-4 border border-[--surface-gray-2] bg-surface-gray-2 px-[7px] py-[5px] text-left text-sm text-ink-gray-4 hover:border-outline-elevation-2 hover:bg-surface-gray-3"
            @click="startDocumentComment"
          >
            {{ __('Add a comment') }}
          </button>
        </template>
        <CommentDraftCard
          v-for="draft in textDrafts"
          :key="draft.clientId"
          :draft
          :quote="drafts.quoteOf(draft.anchor)"
          :label="draftLabel"
          @write="writeDraft(draft, $event)"
          @post="postDraft(draft)"
          @discard="discardDraft(draft)"
        />
        <p v-if="isEmpty" class="px-2 text-p-sm text-ink-gray-5">{{ emptyText }}</p>
        <ul class="space-y-1.5">
          <CommentDraftRow
            v-for="draft in sentDrafts"
            :key="draft.clientId"
            :draft
            :quote="drafts.quoteOf(draft.anchor)"
            @retry="retryDraft(draft)"
            @discard="discardSentDraft(draft)"
          />
          <template v-for="{ key, row } in shownItems" :key>
            <li
              v-if="row"
              ref="rowItems"
              :data-thread="row.thread.name"
              class="group relative rounded-4 hover:bg-surface-gray-1"
              @mouseenter="lightThread(row.thread)"
              @mouseleave="dimThread"
            >
              <button
                type="button"
                class="block w-full space-y-1 px-2 py-2 text-left"
                @click="openThreadView(row.thread)"
              >
                <span
                  class="flex items-center gap-1.5 text-xs text-ink-gray-5"
                  :class="hasMenu(firstComment(row.thread)) ? 'pr-16' : 'pr-8'"
                >
                  <PersonAvatar
                    :user="firstComment(row.thread).author"
                    :name="authorLabel(firstComment(row.thread))"
                    :image="authorImage(firstComment(row.thread))"
                  />
                  <span class="min-w-0 truncate text-sm-medium text-ink-gray-7">
                    <DriveCommentAuthor
                      :author="firstComment(row.thread).author"
                      :author-name="firstComment(row.thread).author_name"
                      >{{ authorText(firstComment(row.thread)) }}</DriveCommentAuthor
                    >
                  </span>
                  <span v-if="isUnread(row.thread)" class="flex shrink-0 items-center">
                    <span class="size-1.5 rounded-full bg-surface-amber-7" aria-hidden="true" />
                    <span class="sr-only">{{ __('Unread') }}</span>
                  </span>
                  <span class="shrink-0">{{ dayOrTime(firstComment(row.thread)) }}</span>
                  <span v-if="isEdited(firstComment(row.thread))" class="shrink-0">
                    {{ __('(edited)') }}
                  </span>
                </span>
                <span v-if="row.quote || row.where" class="block py-0.5">
                  <span
                    class="flex gap-1.5 border-l-2 border-outline-gray-3 pl-2 text-sm text-ink-gray-5"
                  >
                    <span class="truncate">{{ row.quote }}</span>
                    <span v-if="row.where" class="shrink-0 text-xs leading-5">{{ row.where }}</span>
                  </span>
                </span>
                <span class="flex gap-1 text-sm">
                  <span class="min-w-0 flex-1 truncate text-ink-gray-7">
                    <CommentText
                      :content="firstComment(row.thread).content"
                      :mentions="firstComment(row.thread).mentions"
                    />
                  </span>
                  <span v-if="replies(row.thread).length" class="shrink-0 text-ink-gray-5">
                    · {{ repliesLabel(row.thread) }}
                  </span>
                </span>
              </button>
              <div
                v-if="canComment"
                class="invisible absolute right-2 top-[3px] flex items-center group-focus-within:visible group-hover:visible"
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
            <li v-else role="none" class="pt-2 first:pt-0">
              <button
                type="button"
                class="group flex w-full items-center rounded-4 px-2 py-1.5 text-left text-sm text-ink-gray-5 hover:bg-surface-gray-2"
                :aria-expanded="isResolvedShown"
                @click="toggleResolvedShown"
              >
                {{ __('Resolved · {0}', [resolvedRows.length]) }}
                <span
                  class="lucide-chevron-right ml-auto size-4 transition-transform duration-200 group-aria-expanded:rotate-90"
                  aria-hidden="true"
                />
              </button>
            </li>
          </template>
        </ul>
      </div>
    </template>
  </div>
</template>
