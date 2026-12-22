<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import { erpnextLogo } from '@/platform/brand'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useFrappeAccount, useFrappeConnect } from '@/platform/frappe-account'
import { PHONE_ACTION, useScreenSize } from '@/platform/phone-width'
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
  >
    <template #icon><img :src="erpnextLogo" alt="" /></template>
    <template #actions>
      <div v-if="isMobile" class="flex flex-col gap-2">
        <Button
          variant="solid"
          size="lg"
          :class="PHONE_ACTION"
          class="w-full"
          :label="__('Connect')"
          :loading="connecting.isPending"
          @click="onConnect"
        />
        <Button
          size="lg"
          class="w-full"
          :class="PHONE_ACTION"
          :label="__('Not now')"
          @click="open = false"
        />
      </div>
      <div v-else class="flex justify-end gap-2">
        <Button size="md" :label="__('Not now')" @click="open = false" />
        <Button
          variant="solid"
          size="md"
          :label="__('Connect')"
          :loading="connecting.isPending"
          @click="onConnect"
        />
      </div>
    </template>
  </AdaptiveDialog>
</template>
