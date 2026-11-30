<template>
  <div
    class="flex min-w-0 items-center gap-2 max-sm:gap-1.5"
    aria-hidden="true"
    data-outline="thread-actions"
  >
    <template v-for="(count, group) in groups" :key="group">
      <Divider v-if="group" v-bind="GROUP_LINE" />
      <div class="flex items-center space-x-2">
        <ThreadButtonOutline v-for="n in count" :key="n" />
      </div>
    </template>
    <ThreadButtonOutline v-if="isMobile && !drafts" class="ml-0.5" />
  </div>
</template>

<script setup lang="ts">
import { Divider } from 'frappe-ui'
import { computed } from 'vue'

import ThreadButtonOutline from '@/apps/mail/components/ThreadButtonOutline.vue'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { GROUP_LINE } from '@/apps/mail/utils/toolbarGroups'

const { drafts = false } = defineProps<{ drafts?: boolean }>()
const { isMobile } = useScreenSize()

const groups = computed(() => (drafts ? [1] : isMobile.value ? [4] : [5, 2, 2]))
</script>
