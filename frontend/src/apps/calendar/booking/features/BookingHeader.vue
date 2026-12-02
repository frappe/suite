<template>
  <header
    class="space-y-4 border-b border-outline-gray-1 px-4 py-6 sm:px-6 lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r"
  >
    <template v-if="title">
      <div v-if="host" class="flex items-center gap-3">
        <Avatar size="2xl" :image="host.user_image ?? undefined" :label="host.full_name" />
        <span class="text-base text-ink-gray-6">{{ host.full_name }}</span>
      </div>
      <h1 class="text-2xl-semibold text-ink-gray-9">{{ title }}</h1>
      <p class="flex items-center gap-2 text-base text-ink-gray-6">
        <span class="lucide-clock size-4" aria-hidden="true" />
        {{ lengthLabel(lengthMinutes) }}
      </p>
      <p v-if="when" class="flex items-start gap-2 text-base text-ink-gray-8">
        <span class="lucide-calendar-check mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span :class="{ 'line-through text-ink-gray-5': struck }">{{ when }}</span>
      </p>
      <p v-if="description" class="whitespace-pre-line text-p-base text-ink-gray-7">
        {{ description }}
      </p>
    </template>
    <template v-else>
      <div class="flex items-center gap-3">
        <Skeleton class="size-12 rounded-full" />
        <Skeleton class="h-4 w-32" />
      </div>
      <Skeleton class="h-6 w-48" />
      <Skeleton class="h-4 w-20" />
    </template>
  </header>
</template>

<script setup lang="ts">
import { Avatar, Skeleton } from 'frappe-ui'

import { lengthLabel } from '@/apps/calendar/booking/internal/labels'

defineProps<{
  title?: string
  host?: { full_name: string; user_image: string | null }
  lengthMinutes: number
  when?: string
  struck?: boolean
  description?: string | null
}>()
</script>
