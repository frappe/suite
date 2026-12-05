<template>
  <div
    role="status"
    aria-busy="true"
    :aria-label="__('Loading')"
    :data-area-frame-skeleton="area.id"
    :data-pane="pane"
    class="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col"
  >
    <AreaSidebar v-if="sidebarTitle" :area="area.id" :title="sidebarTitle" loading />

    <div v-if="pane === 'calendar'" class="flex min-h-0 min-w-0 flex-1 flex-col p-4">
      <div class="mb-4 flex h-8 shrink-0 items-center justify-between">
        <div class="flex items-center gap-x-2">
          <Skeleton class="h-7 w-28 rounded" />
          <Skeleton class="h-4 w-32 rounded-4" />
        </div>
        <Skeleton class="h-8 w-48 rounded" />
      </div>
      <div
        class="grid min-h-0 flex-1 grid-cols-7 grid-rows-5 overflow-hidden rounded-lg border border-outline-gray-1"
      >
        <div
          v-for="cell in CALENDAR_CELLS"
          :key="cell"
          class="border-b border-r border-outline-gray-1 p-2 [&:nth-child(7n)]:border-r-0 [&:nth-last-child(-n+7)]:border-b-0"
        >
          <Skeleton class="h-3 w-5 rounded-4" />
        </div>
      </div>
    </div>

    <template v-else>
      <PageHeader>
        <PageHeaderTitle v-if="pane === 'page'" class="md:-ms-1" :title="area.label()" />
        <Skeleton v-else class="h-4 w-32 rounded-4" />
      </PageHeader>

      <div v-if="pane === 'page'" class="min-h-0 flex-1 overflow-hidden">
        <div class="mx-auto flex w-full max-w-4xl flex-col gap-8 px-5 py-6">
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Skeleton v-for="tile in PAGE_TILES" :key="tile" class="h-20 rounded-lg" />
          </div>
          <div class="flex flex-col gap-3">
            <Skeleton class="h-4 w-24 rounded-4" />
            <Skeleton v-for="row in PAGE_ROWS" :key="row" class="h-10 rounded-lg" />
          </div>
        </div>
      </div>

      <div v-else class="min-h-0 flex-1 overflow-hidden">
        <div
          v-for="row in LIST_ROWS"
          :key="row"
          class="flex items-center gap-3 border-b border-outline-gray-1 px-3 py-3 sm:px-5"
        >
          <Skeleton class="size-7 shrink-0 rounded-full" />
          <div class="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton class="h-3 rounded-4" :style="{ width: `${20 + ((row * 13) % 25)}%` }" />
            <Skeleton class="h-3 rounded-4" :style="{ width: `${45 + ((row * 17) % 40)}%` }" />
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { PageHeader, PageHeaderTitle, Skeleton } from 'frappe-ui'
import { computed } from 'vue'

import { AreaSidebar } from '@/platform/area-sidebar'
import type { AreaDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ area: AreaDefinition }>()

const CALENDAR_CELLS = 35
const PAGE_TILES = 4
const PAGE_ROWS = 3
const LIST_ROWS = 12

const pane = computed(() => props.area.skeleton?.pane ?? 'list')
const sidebarTitle = computed(() => props.area.skeleton?.sidebarTitle?.())
</script>
