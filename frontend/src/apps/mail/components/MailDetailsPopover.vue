<template>
  <Popover>
    <template #trigger>
      <ChevronDown
        class="text-ink-gray-5 hover:bg-surface-gray-2 mt-px h-3.5 w-3.5 cursor-pointer rounded-1"
        @click.stop
      />
    </template>
    <template #default>
      <MailDetails :mail />
    </template>
  </Popover>
</template>

<script lang="ts" setup>
import { Popover } from 'frappe-ui'
import { ChevronDown } from 'lucide-vue-next'

import MailDetails from '@/apps/mail/components/MailDetails.vue'
import type { Mail } from '@/apps/mail/types'

defineProps<{ mail: Mail }>()
</script>
