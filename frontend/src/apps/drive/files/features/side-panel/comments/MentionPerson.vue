<script setup lang="ts">
import { Avatar, Badge } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import type { MentionUser } from './people'

defineProps<{ person: MentionUser }>()
</script>

<template>
  <Avatar size="md" :image="person.user_image ?? undefined" :label="person.label" />
  <span class="flex min-w-0 flex-1 flex-col">
    <span class="flex min-w-0 items-center gap-1.5">
      <span class="truncate text-ink-gray-8">{{ person.label }}</span>
      <Badge
        v-if="person.is_guest"
        :label="__('Guest')"
        theme="gray"
        variant="subtle"
        size="sm"
        class="shrink-0"
      />
    </span>
    <span v-if="person.email !== person.label" class="truncate text-xs text-ink-gray-5">
      {{ person.email }}
    </span>
  </span>
  <span v-if="person.has_access === false" class="shrink-0 text-xs text-ink-gray-5">
    {{ __('No access') }}
  </span>
</template>
