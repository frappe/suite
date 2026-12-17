<template>
  <div class="sn-follow peer-colour" :style="colourStyle(colour)" data-following>
    <div class="sn-follow-bar">
      <Button
        size="sm"
        variant="outline"
        icon-right="lucide-x"
        :label="__('Following {0}', [name])"
        :aria-label="__('Stop following {0}', [name])"
        :tooltip="__('Stop following')"
        @click="emit('stop')"
      >
        <template #prefix>
          <span class="sn-follow-dot" aria-hidden="true" />
        </template>
      </Button>
    </div>
  </div>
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
.sn-follow {
  box-shadow: inset 0 0 0 2px var(--peer-solid);
  inset: 0;
  pointer-events: none;
  position: absolute;
  z-index: 26;
}

.sn-follow-bar {
  left: 50%;
  pointer-events: auto;
  position: absolute;
  top: 0;
  transform: translateX(-50%);
}

.sn-follow-dot {
  background-color: var(--peer-solid);
  @apply rounded-full;
  height: 8px;
  width: 8px;
}
</style>
