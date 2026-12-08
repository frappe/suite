<template>
  <div
    role="status"
    aria-busy="true"
    :aria-label="__('Loading')"
    :data-area-frame-skeleton="area.id"
    :data-pane="skeleton.pane"
    class="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col"
  >
    <AreaSidebar v-if="sidebarTitle" :area="area.id" :title="sidebarTitle" loading />

    <div
      v-if="phoneHeader"
      data-phone-header
      class="flex h-14 shrink-0 items-center px-4 sm:hidden"
    >
      <Skeleton class="h-7 w-36 rounded-4" />
    </div>

    <div
      v-if="skeleton.pane === 'calendar'"
      class="flex min-h-0 min-w-0 flex-1 flex-col sm:p-4"
      data-calendar-surface
    >
      <div class="mb-4 hidden h-8 shrink-0 items-center justify-between sm:flex">
        <div class="flex items-center gap-x-2">
          <Skeleton class="h-7 w-28 rounded-4" />
          <Skeleton class="h-4 w-32 rounded-4" />
        </div>
        <Skeleton class="h-8 w-48 rounded-4" />
      </div>
      <div
        class="grid min-h-0 flex-1 grid-cols-7 grid-rows-5 overflow-hidden sm:rounded-6 sm:border sm:border-outline-gray-1"
      >
        <div
          v-for="cell in CALENDAR_CELLS"
          :key="cell"
          class="border-b border-r border-outline-gray-1 p-2 [&:nth-child(7n)]:border-r-0 sm:[&:nth-last-child(-n+7)]:border-b-0"
        >
          <Skeleton class="h-3 w-5 rounded-4" />
        </div>
      </div>
    </div>

    <template v-else>
      <PageHeader :class="{ 'hidden sm:flex': phoneHeader }">
        <PageHeaderTitle v-if="skeleton.pane === 'page'" class="md:-ms-1" :title="area.label()" />
        <Skeleton v-else class="h-4 w-32 rounded-4" />
      </PageHeader>

      <div v-if="skeleton.pane === 'page'" class="min-h-0 flex-1 overflow-hidden">
        <div class="mx-auto flex w-full max-w-4xl flex-col gap-8 px-5 py-6">
          <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Skeleton v-for="tile in PAGE_TILES" :key="tile" class="h-20 rounded-6" />
          </div>
          <div class="flex flex-col gap-3">
            <Skeleton class="h-4 w-24 rounded-4" />
            <Skeleton v-for="row in PAGE_ROWS" :key="row" class="h-10 rounded-6" />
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
import { useRoute } from 'vue-router'

import { AreaSidebar } from '@/platform/area-sidebar'
import type { AreaDefinition } from '@/platform/contracts'
import { useShellPhoneChrome } from '@/platform/phone-chrome'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ area: AreaDefinition }>()

const CALENDAR_CELLS = 35
const PAGE_TILES = 4
const PAGE_ROWS = 3
const LIST_ROWS = 12

const route = useRoute()
const { isMobile } = useScreenSize()

const skeleton = computed(() => props.area.skeleton)
const sidebarTitle = computed(() => skeleton.value.sidebarTitle?.())
const phoneHeader = computed(
  () => skeleton.value.pane === 'calendar' || !!skeleton.value.phoneHeader,
)

useShellPhoneChrome(() => isMobile.value && !!skeleton.value.shellPhoneChrome?.(route.path))
</script>
