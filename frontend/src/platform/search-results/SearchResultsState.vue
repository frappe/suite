<template>
  <!-- A failed search and an empty one look alike as a bare list, and call for opposite next
       steps: one is tried again, the other is widened. -->
  <LoadFailed v-if="failed" :title="__('The search didn’t go through')" :retry="retry" />
  <div v-else class="flex flex-col items-center gap-3 px-6 py-12 text-center">
    <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5">
      <span class="lucide-search-x size-6" aria-hidden="true" />
    </div>
    <div class="flex flex-col gap-1">
      <p class="text-p-base-medium text-ink-gray-8">{{ title }}</p>
      <p v-if="description" class="text-p-sm text-ink-gray-5">{{ description }}</p>
    </div>
    <div v-if="waysOut?.length" class="flex flex-wrap justify-center gap-2">
      <Button
        v-for="way in waysOut"
        :key="way.label"
        :icon-left="way.icon"
        :label="way.label"
        @click="way.onClick"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import { LoadFailed } from '@/platform/load-failed'
import { translate as __ } from '@/platform/translation'

import type { SearchWayOut } from '.'

defineProps<{
  /** What found nothing, said back to the person who searched. */
  title: string
  description?: string
  /** Changes to the search that could find something; only the ones that apply. */
  waysOut?: SearchWayOut[]
  failed?: boolean
  retry: () => Promise<unknown>
}>()
</script>
