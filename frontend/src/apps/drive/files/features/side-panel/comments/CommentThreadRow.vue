<script setup lang="ts">
import { Button, Dropdown, type DropdownOptions } from 'frappe-ui'
import { computed } from 'vue'

import DriveCommentAuthor from '@/apps/drive/files/features/CommentAuthor.vue'
import { dayOrTime } from '@/platform/collab/versionDates'
import { translate as __ } from '@/platform/translation'

import {
  authorImage,
  authorLabel,
  authorText,
  commentTime,
  lastComment,
  repliers,
  replies,
  repliesLabel,
  resolveIcon,
  resolveLabel,
} from './commentDetails'
import CommentText from './CommentText.vue'
import PersonAvatar from './PersonAvatar.vue'
import type { ThreadRow } from './threadRows'

const props = defineProps<{
  row: ThreadRow
  isUnread: boolean
  canComment: boolean
  menu: DropdownOptions | undefined
}>()
const emit = defineEmits<{ open: []; resolve: [] }>()

const thread = computed(() => props.row.thread)
const first = computed(() => thread.value.comments[0])
const hasPlace = computed(() => !!props.row.quote || !!props.row.where)
const textClass = computed(() => (props.isUnread ? 'text-ink-gray-9' : 'text-ink-gray-7'))
</script>

<template>
  <li class="group relative border-b border-outline-gray-1 hover:bg-surface-gray-1">
    <button type="button" class="flex w-full gap-2 px-4 py-3 text-left" @click="emit('open')">
      <span class="relative flex shrink-0">
        <span
          v-if="isUnread"
          class="absolute -left-[9px] top-2 size-1.5 rounded-full bg-surface-blue-7"
          aria-hidden="true"
        />
        <PersonAvatar :user="first.author" :name="authorLabel(first)" :image="authorImage(first)" />
      </span>
      <span class="min-w-0 flex-1 space-y-0.5">
        <span class="flex items-baseline gap-1.5 pr-14">
          <span class="min-w-0 truncate text-sm-medium text-ink-gray-8">
            <DriveCommentAuthor :author="first.author" :author-name="first.author_name">{{
              authorText(first)
            }}</DriveCommentAuthor>
          </span>
          <span class="shrink-0 text-xs text-ink-gray-5">
            {{ commentTime(first) }}
          </span>
          <span v-if="isUnread" class="sr-only">{{ __('Unread') }}</span>
        </span>
        <span
          v-if="hasPlace"
          class="flex items-baseline gap-1.5 border-l-2 border-[color:var(--ink-amber-4)] pl-2 text-sm text-ink-gray-7"
        >
          <span class="truncate">{{ row.quote }}</span>
          <span v-if="row.where" class="shrink-0 text-xs text-ink-gray-5">
            {{ row.where }}
          </span>
        </span>
        <span class="line-clamp-2 text-p-sm" :class="textClass">
          <CommentText :content="first.content" :mentions="first.mentions" />
        </span>
        <span
          v-if="replies(thread).length"
          class="flex items-center gap-1.5 pt-0.5 text-xs text-ink-gray-5"
        >
          <span class="flex">
            <PersonAvatar
              v-for="reply in repliers(thread)"
              :key="reply.name"
              :user="reply.author"
              :name="authorLabel(reply)"
              :image="authorImage(reply)"
              size="xs"
              class="ring-1 ring-[var(--surface-base)]"
            />
          </span>
          {{ repliesLabel(thread) }} · {{ dayOrTime(lastComment(thread)) }}
        </span>
      </span>
    </button>
    <div
      v-if="canComment"
      class="invisible absolute right-2 top-1.5 flex items-center group-focus-within:visible group-hover:visible [@media(hover:none)]:visible"
    >
      <Dropdown v-if="menu" :options="menu" align="end">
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
        :icon="resolveIcon(thread)"
        :aria-label="resolveLabel(thread)"
        :tooltip="resolveLabel(thread)"
        @click="emit('resolve')"
      />
    </div>
  </li>
</template>
