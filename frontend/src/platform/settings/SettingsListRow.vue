<template>
  <div
    class="max-sm:active:bg-surface-gray-2 -mx-2 flex items-center rounded-4 px-3 max-sm:-mx-4 max-sm:px-4"
    :class="{ 'hover:bg-surface-gray-1': isMobile || openable }"
  >
    <button
      type="button"
      class="flex min-w-0 flex-1 text-left"
      :aria-haspopup="isMobile ? 'dialog' : undefined"
      :disabled="!isMobile && !openable"
      @click="isMobile ? (menuOpen = true) : emit('open')"
    >
      <slot />
    </button>
    <slot name="trailing" />
    <AdaptiveDropdown v-if="isMobile" v-model:open="menuOpen" :options :title />
    <AdaptiveDropdown v-else :options :title>
      <Button variant="ghost" :aria-label="menuLabel ?? __('{0} options', [title])">
        <template #icon>
          <Ellipsis class="text-ink-gray-5 h-4 w-4" />
        </template>
      </Button>
    </AdaptiveDropdown>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { Ellipsis } from 'lucide-vue-next'
import { ref } from 'vue'

import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const { openable = true } = defineProps<{
  title: string
  options: InstanceType<typeof AdaptiveDropdown>['$props']['options']
  openable?: boolean
  menuLabel?: string
}>()
defineSlots<{ default?: () => unknown; trailing?: () => unknown }>()
const emit = defineEmits<{ open: [] }>()

const { isMobile } = useScreenSize()
const menuOpen = ref(false)
</script>
