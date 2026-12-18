<template>
  <Button
    class="peer-colour max-w-48"
    :style="colourStyle(colour)"
    size="sm"
    variant="outline"
    icon-right="lucide-x"
    :label="__('Following {0}', [name])"
    :aria-label="__('Stop following {0}', [name])"
    :tooltip="__('Stop following')"
    data-following
    @click="emit('stop')"
  >
    <template #prefix>
      <span class="sn-follow-dot" aria-hidden="true" />
    </template>
  </Button>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import '@/platform/collab/peers.css'

import { colourStyle, type PeerColour } from '@/platform/collab/colours'
import { translate as __ } from '@/platform/translation'

defineProps<{ name: string; colour: PeerColour }>()
const emit = defineEmits<{ stop: [] }>()
</script>

<style scoped>
.sn-follow-dot {
  background-color: var(--peer-solid);
  @apply rounded-full;
  flex-shrink: 0;
  height: 8px;
  width: 8px;
}
</style>
