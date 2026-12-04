<template>
  <header class="space-y-4 border-b border-outline-gray-1 px-4 py-6 sm:px-6">
    <template v-if="title">
      <div v-if="host" class="flex items-center gap-3">
        <Avatar size="2xl" :image="host.user_image ?? undefined" :label="host.full_name" />
        <span class="text-base text-ink-gray-6">{{ host.full_name }}</span>
      </div>
      <h1 class="text-2xl-semibold text-ink-gray-9">{{ title }}</h1>
      <p class="flex items-center gap-2 text-base text-ink-gray-8">
        <span
          class="size-4 shrink-0 text-ink-gray-5"
          :class="when ? 'lucide-calendar' : 'lucide-clock'"
          aria-hidden="true"
        />
        <span v-if="when">
          <span :class="{ 'line-through text-ink-gray-5': struck }">{{ when }}</span>
          <span class="text-ink-gray-5"> · {{ lengthLabel(lengthMinutes) }}</span>
        </span>
        <span v-else>{{ lengthLabel(lengthMinutes) }}</span>
      </p>
      <p v-if="description" class="whitespace-pre-line text-p-base text-ink-gray-7">
        {{ description }}
      </p>
    </template>
    <template v-else>
      <div class="flex items-center gap-3">
        <Skeleton class="size-10 rounded-full" />
        <Skeleton class="h-4 w-32 rounded-3" />
      </div>
      <h1 class="text-2xl-semibold">
        <Skeleton class="inline-block h-5 w-48 rounded-3 align-middle" />
      </h1>
      <p class="flex items-center gap-2 text-base">
        <span class="lucide-clock size-4 shrink-0 text-ink-gray-4" aria-hidden="true" />
        <span><Skeleton class="inline-block h-3.5 w-14 rounded-3 align-middle" /></span>
      </p>
      <p class="text-p-base"><Skeleton class="inline-block h-3.5 w-64 rounded-3 align-middle" /></p>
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
