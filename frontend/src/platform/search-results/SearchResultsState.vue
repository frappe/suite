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
      <!-- Only the first way out is a button; two side by side make the reader stop and choose.
           The rest sit as links beside the line that says why they might help. -->
      <p v-if="description || otherWays.length" class="text-p-sm text-ink-gray-5">
        {{ description }}
        <button
          v-for="way in otherWays"
          :key="way.label"
          type="button"
          class="text-ink-gray-7 underline underline-offset-2 hover:text-ink-gray-9"
          @click="way.onClick"
        >
          {{ way.label }}
        </button>
      </p>
    </div>
    <Button v-if="firstWay" :label="firstWay.label" @click="firstWay.onClick" />
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed } from 'vue'

import { LoadFailed } from '@/platform/load-failed'
import { translate as __ } from '@/platform/translation'

import type { SearchWayOut } from '.'

const props = defineProps<{
  /** What found nothing, said back to the person who searched. */
  title: string
  description?: string
  /** Changes to the search that could find something, likeliest first; only the ones that apply. */
  waysOut?: SearchWayOut[]
  failed?: boolean
  retry: () => Promise<unknown>
}>()

const firstWay = computed(() => props.waysOut?.[0])
const otherWays = computed(() => props.waysOut?.slice(1) ?? [])
</script>
