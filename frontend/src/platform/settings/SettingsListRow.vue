<!--
  One item of a settings list: a folder, an address, a signature, a calendar. On a computer a click
  opens it (`open`) and its "…" offers the rest. On a phone the row is one target, and a tap offers
  everything in a sheet, opening it among them, so `options` carries the item's Edit too. Two
  targets in one row read as one under a thumb, and the small one at the edge was the one missed.
-->
<template>
  <!-- Lit under the pointer only where a click opens something -->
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
  /** The item's name: the sheet's title, and what its "…" is named after. */
  title: string
  options: InstanceType<typeof AdaptiveDropdown>['$props']['options']
  /** False where a click has nothing to open (a calendar shared read-only); its menu still shows. */
  openable?: boolean
  /** The "…" button's name, where the title alone would not tell two rows apart. */
  menuLabel?: string
}>()
defineSlots<{ default?: () => unknown }>()
const emit = defineEmits<{ open: [] }>()

const { isMobile } = useScreenSize()
const menuOpen = ref(false)
</script>
