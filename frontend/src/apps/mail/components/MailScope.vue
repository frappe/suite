<template>
  <slot v-if="userResource.data" />
  <slot v-else name="loading">
    <div
      class="flex min-h-0 flex-1 items-center justify-center"
      role="status"
      :aria-label="__('Loading')"
    >
      <LoadingIndicator class="text-ink-gray-5 size-5" />
    </div>
  </slot>
</template>

<script setup lang="ts">
import { LoadingIndicator } from 'frappe-ui'
import { onScopeDispose, provide } from 'vue'

import { provideMailOverlayLayer } from '@/apps/mail/composables/mailOverlayLayer'
import { initSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import dayjs from '@/apps/mail/utils/dayjs'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ socket?: boolean; overlay?: boolean }>()

const { userResource } = userStore()
provide('$user', userResource)
provide('$dayjs', dayjs)
if (props.overlay) provideMailOverlayLayer()
if (props.socket) {
  const socket = initSocket()
  provide('$socket', socket)
  onScopeDispose(() => socket.disconnect())
}
</script>
