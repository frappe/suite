<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const account = useQuery(api.suite.frappeAccount.get)
const connect = useMutation(api.suite.frappeAccount.connect)
const dismissed = useStorage('calendar-frappe-connect-dismissed', false)
const { isMobile } = useScreenSize()

const open = computed({
  get: () => !dismissed.value && !!account.data?.available && !account.data.site_user,
  set: (value) => {
    if (!value) dismissed.value = true
  },
})

async function onConnect() {
  const { pathname, search } = window.location
  const { authorize_url } = await connect.run({ return_to: pathname + search })
  window.location.assign(authorize_url)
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
          :loading="connect.isPending"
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
