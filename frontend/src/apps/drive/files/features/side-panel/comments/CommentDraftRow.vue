<script setup lang="ts">
import { Button, Dropdown, type DropdownOptions } from 'frappe-ui'
import { computed, ref } from 'vue'

import { dayOrTime } from '@/platform/collab/versionDates'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import CommentText from './CommentText.vue'
import PersonAvatar from './PersonAvatar.vue'
import type { ShownDraft } from './useCommentDrafts'

const props = defineProps<{ draft: ShownDraft; quote: string; isHeld?: boolean }>()
const emit = defineEmits<{ retry: []; discard: []; open: [] }>()

const me = useSession().user
const myUser = computed(() => me.value?.id ?? 'Guest')
const myName = computed(() => me.value?.fullName ?? __('You'))
const myImage = computed(() => me.value?.avatar ?? undefined)
const sentAt = dayOrTime({ creation: new Date().toISOString() })
const isOpen = ref(false)
const isMenuOpen = ref(false)
const isNotPosted = computed(() => !props.draft.isPosting)
const isExpanded = computed(() => {
  if (props.isHeld) {
    return undefined
  }

  return isOpen.value
})
const openLabel = computed(() => {
  if (props.isHeld) {
    return __('Open draft: {0}', [props.draft.text])
  }

  return undefined
})
const textClass = computed(() => (isOpen.value ? 'whitespace-pre-wrap' : 'line-clamp-2'))
const menuClass = computed(() => {
  if (isMenuOpen.value) {
    return ''
  }

  return 'invisible group-hover:visible group-focus-within:visible'
})
const actions: DropdownOptions = [
  { label: 'Discard', icon: 'lucide-trash-2', onClick: () => emit('discard') },
]

function toggle() {
  if (props.isHeld) {
    emit('open')
  } else {
    isOpen.value = !isOpen.value
  }
}

function noteMenu(isShown: boolean) {
  isMenuOpen.value = isShown
}
</script>

<template>
  <li class="group relative border-b border-outline-gray-1 hover:bg-surface-gray-1">
    <div class="flex gap-2 px-4 py-3">
      <PersonAvatar :user="myUser" :name="myName" :image="myImage" class="shrink-0" />
      <div class="min-w-0 flex-1 space-y-0.5">
        <p class="flex items-baseline gap-1.5 pr-14 text-xs text-ink-gray-5">
          <button
            type="button"
            class="min-w-0 truncate text-left text-sm-medium text-ink-gray-8"
            :aria-expanded="isExpanded"
            :aria-label="openLabel"
            @click="toggle"
          >
            {{ myName }}
          </button>
          <span v-if="isHeld" class="shrink-0">{{ __('Draft') }}</span>
          <template v-else-if="isNotPosted">
            <span class="shrink-0">{{ __('Not posted ·') }}</span>
            <button
              type="button"
              class="shrink-0 text-ink-gray-8 hover:underline"
              @click="emit('retry')"
            >
              {{ __('Retry') }}
            </button>
          </template>
          <span v-else class="shrink-0">{{ sentAt }}</span>
        </p>
        <p
          v-if="quote"
          class="truncate border-l-2 border-[color:var(--ink-amber-4)] pl-2 text-sm text-ink-gray-7"
          @click="toggle"
        >
          {{ quote }}
        </p>
        <p class="text-p-sm text-ink-gray-7" :class="textClass" @click="toggle">
          <CommentText :content="draft.text" />
        </p>
      </div>
    </div>
    <div v-if="isNotPosted" class="absolute right-2 top-1.5" :class="menuClass">
      <Dropdown :options="actions" align="end" @update:open="noteMenu">
        <Button
          size="sm"
          variant="ghost"
          icon="lucide-ellipsis"
          :aria-label="__('More comment actions')"
        />
      </Dropdown>
    </div>
  </li>
</template>
