<template>
  <span v-if="!reason" class="text-ink-red-6 whitespace-nowrap">{{ __('Not saved') }}</span>
  <TooltipProvider v-else :delay-duration="500">
    <TooltipRoot v-model:open="open" disable-closing-trigger>
      <TooltipTrigger
        type="button"
        class="touch-target text-ink-red-6 focus-visible:ring-outline-gray-3 whitespace-nowrap rounded focus-visible:ring-2"
        @mousedown.prevent
        @click.stop="open = true"
      >
        {{ __('Not saved') }}
      </TooltipTrigger>
      <TooltipPortal :to="portalTarget">
        <TooltipContent side="top" :side-offset="4" :collision-padding="8" class="z-[100]">
          <div
            class="rounded-4 bg-surface-gray-10 text-ink-base max-w-72 px-2 py-1 text-xs shadow-xl"
          >
            {{ reason }}
          </div>
          <TooltipArrow class="fill-surface-gray-10" :width="8" :height="4" />
        </TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>

<script setup lang="ts">
import { usePortalTarget } from 'frappe-ui'
import {
  TooltipArrow,
  TooltipContent,
  TooltipPortal,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
} from 'reka-ui'
import { ref } from 'vue'

import { translate as __ } from '@/platform/translation'

const { reason = '' } = defineProps<{ reason?: string }>()
const open = ref(false)
const portalTarget = usePortalTarget()
</script>
