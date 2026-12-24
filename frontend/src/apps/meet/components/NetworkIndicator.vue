<template>
  <Tooltip v-if="severity" :text="message" class="contents">
    <div
      v-bind="$attrs"
      class="bg-black/60 rounded-full p-1.5"
      role="img"
      :aria-label="message"
      :data-network-status="severity"
    >
      <WifiAlertIcon class="w-4 h-4 text-white" />
    </div>
  </Tooltip>
</template>

<script setup lang="ts">
import { Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

import WifiAlertIcon from '../icons/WifiAlertIcon.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ quality?: string }>()
const severity = computed(() =>
  props.quality === 'poor' || props.quality === 'critical' ? props.quality : null,
)
const message = computed(() =>
  severity.value === 'critical'
    ? __('Your internet connection is unstable. Video and audio might lag or drop.')
    : __('Your internet connection is weak. You might notice some lag.'),
)
</script>
