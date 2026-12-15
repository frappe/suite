<template>
  <div
    class="flex flex-col items-center justify-center gap-3 rounded-6 bg-surface-gray-2 px-6 text-center text-ink-gray-8"
    data-content-share-card
  >
    <span class="size-10 text-ink-gray-6" :class="icon" aria-hidden="true" />
    <p class="max-w-full truncate text-xl font-semibold">{{ share.title }}</p>
    <p class="text-base text-ink-gray-6">{{ __('{0} is sharing this', [share.sharer_name]) }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { RecordedContentShare } from '../../../../../suite/meet/types'

const props = defineProps<{ share: RecordedContentShare }>()

const ICONS = new Map([
  ['document', 'lucide-file-text'],
  ['spreadsheet', 'lucide-sheet'],
  ['presentation', 'lucide-presentation'],
  ['whiteboard', 'lucide-pen-tool'],
])
const icon = computed(() => ICONS.get(props.share.kind) ?? 'lucide-file')
</script>
