<template>
  <span class="relative inline-flex">
    <Avatar :image="session.user.value?.avatar ?? undefined" :label="label" :size="size" />
    <span
      v-if="due"
      role="img"
      :aria-label="__('Set up 2FA')"
      class="absolute -right-0.5 -top-0.5 size-2 rounded-full ring-2 ring-[var(--surface-sidebar)]"
      :class="urgent ? 'bg-surface-red-6' : 'bg-surface-amber-6'"
    />
  </span>
</template>

<script setup lang="ts">
import { Avatar } from 'frappe-ui'

import { useSession } from '@/platform/session'
import { useTwoFactorDeadline } from '@/shell/twoFactorDeadline'

defineProps<{ label: string; size: 'sm' | 'md' }>()

const session = useSession()
const { due, urgent } = useTwoFactorDeadline()
</script>
