<template>
  <Popover>
    <template #trigger>
      <span
        class="lucide-chevron-down text-ink-gray-5 hover:bg-surface-gray-2 mt-px h-3.5 w-3.5 cursor-pointer rounded-1"
        @click.stop
        aria-hidden="true"
      />
    </template>
    <template #default>
      <MailDetails :mail />
    </template>
  </Popover>
</template>

<script lang="ts" setup>
import { Popover } from 'frappe-ui'

import MailDetails from '@/apps/mail/components/MailDetails.vue'
import type { Mail } from '@/apps/mail/types'

defineProps<{ mail: Mail }>()
</script>
