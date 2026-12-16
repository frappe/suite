<template>
  <template v-if="isHovered && !isMobile">
    <Tooltip v-for="action in actions" :key="action.label" :text="action.label">
      <Button
        variant="ghost"
        class="action-btn"
        :aria-label="action.label"
        @click.stop.prevent="action.onClick"
      >
        <template #icon>
          <span :class="action.icon" class="icon text-ink-gray-5" aria-hidden="true" />
        </template>
      </Button>
    </Tooltip>
  </template>
  <Tooltip
    v-if="pinnable && (isHovered || pinned) && !isMobile"
    :text="pinned ? __('Unpin') : __('Pin to top')"
  >
    <Button
      variant="ghost"
      class="action-btn"
      :aria-label="pinned ? __('Unpin') : __('Pin to top')"
      @click.stop.prevent="emit('setPinned', !pinned)"
    >
      <template #icon>
        <span
          v-if="pinned"
          class="lucide-pin icon pinned"
          :style="PINNED_PIN_STYLE"
          aria-hidden="true"
        />
        <span v-else class="lucide-pin icon text-ink-gray-5" aria-hidden="true" />
      </template>
    </Button>
  </Tooltip>
  <Button
    v-else-if="pinnable && pinned && isMobile"
    variant="ghost"
    class="action-btn"
    :class="{ 'before-star': starrable }"
    :aria-label="__('Unpin')"
    @click.stop.prevent="emit('setPinned', false)"
  >
    <template #icon>
      <span class="lucide-pin h-5 w-5" :style="PINNED_PIN_STYLE" aria-hidden="true" />
    </template>
  </Button>
  <Tooltip v-if="starrable && !isMobile" :text="flagged ? __('Unstar') : __('Star')">
    <Button
      variant="ghost"
      class="action-btn"
      :aria-label="flagged ? __('Unstar') : __('Star')"
      @click.stop.prevent="emit('setFlagged', !flagged)"
    >
      <template #icon>
        <span
          class="lucide-star icon text-ink-gray-5"
          :class="{ flagged }"
          :style="flagged ? FLAGGED_STAR_STYLE : ''"
          aria-hidden="true"
        />
      </template>
    </Button>
  </Tooltip>
  <Button
    v-else-if="starrable"
    variant="ghost"
    class="action-btn"
    :class="{ 'after-pin': pinnable && pinned }"
    :aria-label="flagged ? __('Unstar') : __('Star')"
    @click.stop.prevent="emit('setFlagged', !flagged)"
  >
    <template #icon>
      <span
        class="lucide-star text-ink-gray-5 h-5 w-5"
        :class="{ flagged }"
        :style="flagged ? FLAGGED_STAR_STYLE : ''"
        aria-hidden="true"
      />
    </template>
  </Button>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import { useRowActions, type RowActionKey } from '@/apps/mail/composables/useRowActions'
import { FLAGGED_STAR_STYLE, PINNED_PIN_STYLE } from '@/apps/mail/constants'
import type { Thread } from '@/apps/mail/types'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { onlyDrafts } from '@/apps/mail/utils/threadSummary'

const {
  isHovered,
  threads,
  showStar = true,
  unarchive = false,
  drafts = false,
  pinnable = false,
} = defineProps<{
  isHovered: boolean
  threads: Thread[]
  showStar?: boolean
  unarchive?: boolean
  drafts?: boolean
  pinnable?: boolean
}>()

const emit = defineEmits([
  'setSeen',
  'archive',
  'unarchive',
  'trash',
  'delete',
  'setFlagged',
  'setPinned',
])

const { isMobile } = useScreenSize()

const flagged = computed(() => !!threads[0]?.flagged)
const pinned = computed(() => !!threads[0]?.pinned)

const starrable = computed(() => showStar && !drafts && !threads.every(onlyDrafts))

const run: Record<RowActionKey, () => void> = {
  unread: () => emit('setSeen', false),
  read: () => emit('setSeen', true),
  archive: () => emit('archive'),
  unarchive: () => emit('unarchive'),
  trash: () => emit('trash'),
  delete: () => emit('delete'),
}

const rowActions = useRowActions(() => ({ threads, unarchive, drafts }))
const actions = computed(() =>
  rowActions.value.map((action) => ({ ...action, onClick: run[action.key] })),
)
</script>

<style scoped>
.action-btn {
  @apply inline-flex size-4 shrink-0 items-center justify-center !bg-transparent max-sm:size-5;
  @apply relative after:absolute after:content-[''] max-sm:after:-bottom-2.5 max-sm:after:-left-6 max-sm:after:-right-6 max-sm:after:-top-6 sm:after:-inset-1.5;
}

.action-btn.before-star {
  @apply max-sm:after:-right-1.5;
}
.action-btn.after-pin {
  @apply max-sm:after:-left-1.5;
}

@media (hover: hover) {
  .action-btn:hover > :not(.flagged, .pinned) {
    color: var(--ink-gray-8) !important;
    stroke-width: 2 !important;
  }
}
</style>
