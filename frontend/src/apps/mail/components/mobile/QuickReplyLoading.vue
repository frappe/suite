<template>
  <Teleport :to="overlayLayer ?? 'body'">
    <div class="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-3.5 pt-2" :style="BAR">
      <div
        class="bg-surface-elevation-2 flex h-[88px] items-center justify-center rounded-[24px] border shadow-xl"
        role="status"
        :aria-label="__('Loading')"
      >
        <LoadingIndicator class="text-ink-gray-5 size-5" />
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { LoadingIndicator, usePortalTarget } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

defineOptions({ inheritAttrs: false })

const overlayLayer = usePortalTarget()
const BAR = { paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }
</script>
