<template>
  <LoadFailed v-if="failed" :title="__('The search didn’t go through')" :retry="retry" />
  <div v-else class="flex flex-col items-center gap-3 px-6 py-12 text-center">
    <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5">
      <span class="lucide-search-x size-6" aria-hidden="true" />
    </div>
    <div class="flex flex-col gap-1">
      <p class="text-p-base-medium text-ink-gray-8">{{ title }}</p>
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
  title: string
  description?: string
  waysOut?: SearchWayOut[]
  failed?: boolean
  retry: () => Promise<unknown>
}>()

const firstWay = computed(() => props.waysOut?.[0])
const otherWays = computed(() => props.waysOut?.slice(1) ?? [])
</script>
