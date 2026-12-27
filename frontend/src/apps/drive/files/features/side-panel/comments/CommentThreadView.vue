<script setup lang="ts">
import { Button, Dropdown } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import type { DocumentThread } from '@/apps/drive'
import type { GuestCommentName } from '@/apps/drive/client/guestName'
import DriveCommentAuthor from '@/apps/drive/files/features/CommentAuthor.vue'
import { dayOrTime } from '@/platform/collab/versionDates'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import CommentComposer from './CommentComposer.vue'
import {
  authorImage,
  authorLabel,
  authorText,
  commentMenu,
  commentTime,
  resolveIcon,
  resolveLabel,
} from './commentDetails'
import { fitsInComment } from './commentLength'
import { submitOnEnter } from './commentMentions'
import CommentText from './CommentText.vue'
import MentionTextarea from './MentionTextarea.vue'
import PersonAvatar from './PersonAvatar.vue'
import type { ThreadRow } from './threadRows'
import type { ThreadActions } from './useThreadChanges'
import { fullName } from './useUsers'

type ThreadComment = DocumentThread['comments'][number]

const props = defineProps<{
  row: ThreadRow
  position: string
  canComment: boolean
  canShare: boolean
  actions: ThreadActions
  guest: GuestCommentName
  me: { user: string; name: string; image?: string }
  mayMention: (text: string, mentionedBefore?: string[]) => Promise<(() => void) | null>
}>()
const replyText = defineModel<string>('replyText', { required: true })
const emit = defineEmits<{
  resolve: []
  delete: [comment: ThreadComment]
  reply: []
  discardReply: []
}>()

const isReplyBoxFocused = ref(false)
const editingComment = defineModel<string | null>('editingComment', { required: true })
const editText = defineModel<string>('editText', { required: true })
const editBoxes = ref<{ focus(): void }[]>([])
const menuComment = ref<string | null>(null)

const thread = computed(() => props.row.thread)
const canReply = computed(() => !thread.value.resolved && props.canComment)
const isReplyBlank = computed(() => !replyText.value.trim())
const isReplying = computed(() => isReplyBoxFocused.value || !isReplyBlank.value)
const isEditBlank = computed(() => !editText.value.trim())
const quoteClass = computed(() => (props.row.where ? 'mt-1.5' : 'mt-1'))
const commentsClass = computed(() => (props.row.quote || props.row.where ? 'mt-4' : 'pt-1'))
const resolvedLabel = computed(() => {
  const { resolved_by: by, resolved_at: at } = thread.value
  if (!by) {
    return __('Resolved')
  }

  const label = __('Resolved by {0}', [fullName(by)])
  if (!at) {
    return label
  }

  const time = dayOrTime({ creation: at })
  return `${label} · ${time}`
})

function isEditing(comment: ThreadComment) {
  return editingComment.value === comment.name
}

function hasMenu(comment: ThreadComment) {
  return !!commentActions(comment) && !isEditing(comment)
}

function menuClass(comment: ThreadComment) {
  if (menuComment.value === comment.name) {
    return ''
  }

  return 'opacity-0 focus-within:opacity-100 group-hover/comment:opacity-100 group-focus-within/comment:opacity-100 [@media(hover:none)]:opacity-100'
}

function noteMenu(comment: ThreadComment, isMenuOpen: boolean) {
  if (isMenuOpen) {
    menuComment.value = comment.name
  } else if (menuComment.value === comment.name) {
    menuComment.value = null
  }
}

function commentActions(comment: ThreadComment) {
  const rights = {
    canComment: props.canComment,
    canShare: props.canShare,
    user: props.me.user,
    isUnsent: props.actions.isUnsent,
  }
  return commentMenu(
    comment,
    rights,
    () => startEdit(comment),
    () => emit('delete', comment),
  )
}

async function startEdit(comment: ThreadComment) {
  menuComment.value = null
  if (!isEditing(comment)) {
    editingComment.value = comment.name
    editText.value = comment.content
  }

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

  if (!text || !fitsInComment(text)) {
    return
  }

  const announce = await props.mayMention(text, comment.mentions)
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

function dropDeletedEdit(comments: ThreadComment[]) {
  const name = editingComment.value
  if (!name || comments.some((comment) => comment.name === name)) {
    return
  }

  stopEdit()
  toast.warning(__("This comment was deleted, so your edit wasn't saved"))
}

watch(() => thread.value.comments, dropDeletedEdit, { immediate: true })

defineExpose({ startEdit })
</script>

<template>
  <div :data-open-thread="thread.name" class="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
    <p v-if="row.where" class="truncate pl-7 pt-1 text-xs text-ink-gray-5">
      {{ row.where }}
    </p>
    <p
      v-if="row.quote"
      class="ml-[9px] line-clamp-3 border-l-2 border-[color:var(--ink-amber-4)] pl-2 text-p-sm text-ink-gray-7"
      :class="quoteClass"
    >
      {{ row.quote }}
    </p>
    <ol class="space-y-4" :class="commentsClass">
      <li v-for="comment in thread.comments" :key="comment.name" class="group/comment">
        <p class="flex min-h-5 items-center gap-2">
          <PersonAvatar
            :user="comment.author"
            :name="authorLabel(comment)"
            :image="authorImage(comment)"
          />
          <span class="min-w-0 truncate text-sm-medium text-ink-gray-8">
            <DriveCommentAuthor :author="comment.author" :author-name="comment.author_name">{{
              authorText(comment)
            }}</DriveCommentAuthor>
          </span>
          <span class="shrink-0 text-xs text-ink-gray-5">{{ commentTime(comment) }}</span>
          <span v-if="hasMenu(comment)" class="-my-1 ml-auto" :class="menuClass(comment)">
            <Dropdown
              :options="commentActions(comment)"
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
          class="mt-1.5 space-y-2 pl-7"
          @submit.prevent="saveEdit(comment)"
        >
          <MentionTextarea
            ref="editBoxes"
            v-model="editText"
            :mentions="comment.mentions"
            :rows="2"
            :aria-label="__('Edit comment')"
            @keydown.esc.stop.prevent="stopEdit"
            @keydown.enter="submitOnEnter($event, () => saveEdit(comment))"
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
        <p v-else class="mt-1.5 whitespace-pre-wrap pl-7 text-p-sm text-ink-gray-8">
          <CommentText :content="comment.content" :mentions="comment.mentions" />
        </p>
        <p
          v-if="actions.isNotSent(comment.name)"
          class="mt-1 flex items-center gap-1.5 pl-7 text-xs text-ink-gray-5"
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
    <p v-if="thread.resolved" class="mt-5 text-xs text-ink-gray-5">
      {{ resolvedLabel }}
    </p>
  </div>
  <form class="border-t border-outline-gray-1 px-4 pb-3 pt-3" @submit.prevent="emit('reply')">
    <CommentComposer
      v-if="canReply"
      v-model="replyText"
      v-model:is-focused="isReplyBoxFocused"
      :guest
      :me
      :is-open="isReplying"
      :placeholder="__('Reply')"
      :aria-label="__('Reply')"
      @keydown.enter="submitOnEnter($event, () => emit('reply'))"
    />
    <div class="flex items-center gap-2" :class="{ 'mt-2': canReply }">
      <span class="text-xs tabular-nums text-ink-gray-5">{{ position }}</span>
      <template v-if="isReplying">
        <Button size="sm" :label="__('Discard')" class="ms-auto" @click="emit('discardReply')" />
        <Button
          type="submit"
          size="sm"
          variant="solid"
          :disabled="isReplyBlank"
          :label="__('Reply')"
        />
      </template>
      <Button
        v-else-if="canComment"
        size="sm"
        variant="subtle"
        :icon-left="resolveIcon(thread)"
        :label="resolveLabel(thread)"
        class="ms-auto"
        @click="emit('resolve')"
      />
    </div>
  </form>
</template>
