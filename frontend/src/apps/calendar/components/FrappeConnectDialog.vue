<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useFrappeAccount, useFrappeConnect } from '@/platform/frappe-account'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const { account, connectedAs } = useFrappeAccount()
const { connect, connecting } = useFrappeConnect()
const dismissed = useStorage('calendar-frappe-connect-dismissed', false)
const { isMobile } = useScreenSize()

const open = computed({
  get: () => !dismissed.value && !!account.data?.available && !connectedAs.value,
  set: (value) => {
    if (!value) dismissed.value = true
  },
})

function onConnect() {
  dismissed.value = true
  return connect()
}
</script>

<template>
  <AdaptiveDialog
    v-model:open="open"
    :title="__('Connect your ERPNext account')"
    :message="__('See your holidays and leave in Calendar.')"
    icon="lucide-tree-palm"
  >
    <template #actions>
      <div :class="isMobile ? 'flex flex-col gap-2' : 'flex justify-end gap-2'">
        <Button
          variant="solid"
          :size="isMobile ? 'lg' : 'md'"
          :class="isMobile && 'w-full'"
          :label="__('Connect')"
          :loading="connecting.isPending"
          @click="onConnect"
        />
        <Button
          :size="isMobile ? 'lg' : 'md'"
          :class="isMobile && 'w-full'"
          :label="__('Not now')"
          @click="open = false"
        />
      </div>
    </template>
  </AdaptiveDialog>
</template>
