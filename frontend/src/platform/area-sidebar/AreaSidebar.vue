<template>
  <Teleport v-if="!isPhone" defer :to="`#${AREA_SIDEBAR_TARGET_ID}`">
    <Sidebar
      :width="AREA_SIDEBAR_WIDTH"
      :collapsible="false"
      role="complementary"
      :aria-label="title"
      :data-area-sidebar="area"
      class="border-r border-outline-gray-1"
    >
      <div class="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-2">
        <span class="truncate text-lg font-semibold text-ink-gray-9">{{ title }}</span>
        <slot name="actions" />
      </div>
      <div class="relative min-h-0 flex-1">
        <ScrollArea ref="scrollArea" class="h-full" viewport-class="px-2 pt-0.5 pb-10">
          <div v-if="loading" v-bind="skeletonAttrs">
            <Skeleton v-for="row in SKELETON_ROWS" :key="row" class="h-7 rounded-4" />
          </div>
          <slot v-else />
        </ScrollArea>
        <div
          v-if="fadeTop"
          class="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-surface-sidebar to-transparent"
        />
        <div
          v-if="fadeBottom"
          class="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-surface-sidebar to-transparent"
        />
      </div>
      <div ref="footer" class="shrink-0 px-2 pb-2 empty:hidden" />
    </Sidebar>
  </Teleport>

  <BottomSheet v-else v-model:open="sheetOpen" :title="sheetTitle ? title : undefined">
    <div
      :data-area-sidebar="area"
      class="area-sidebar-sheet px-3"
      :class="[
        sheetFlush ? 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]' : 'pb-8',
        { 'h-[70dvh]': steadySheet, 'pt-3': !sheetTitle && !sheetFlush },
      ]"
    >
      <div v-if="loading" v-bind="skeletonAttrs">
        <Skeleton v-for="row in SKELETON_ROWS" :key="row" class="h-7 rounded-4" />
      </div>
      <slot v-else />
      <div ref="footer" class="mt-4 empty:hidden" />
    </div>
  </BottomSheet>
</template>

<script setup lang="ts">
import { BottomSheet, ScrollArea, Sidebar, Skeleton } from 'frappe-ui'
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  watch,
  watchEffect,
  type ComponentPublicInstance,
} from 'vue'
import { useRoute } from 'vue-router'

import { showSettings } from '@/platform/settings'

import {
  AREA_SIDEBAR_FOOTER_KEY,
  AREA_SIDEBAR_TARGET_ID,
  isPhone,
  OPEN_AREA_SIDEBAR_EVENT,
  trackAreaSidebar,
} from './state'

const props = withDefaults(
  defineProps<{
    area: string
    title: string
    loading?: boolean
    sheetTitle?: boolean
    steadySheet?: boolean
    sheetFlush?: boolean
  }>(),
  { loading: false, sheetTitle: true, steadySheet: false, sheetFlush: false },
)

defineSlots<{ default?: () => unknown; actions?: () => unknown }>()

const AREA_SIDEBAR_WIDTH = '14rem'
const SKELETON_ROWS = 5
const skeletonAttrs = { class: 'space-y-0.5', 'aria-busy': true, 'data-area-sidebar-skeleton': '' }

const route = useRoute()
const sheetOpen = ref(false)
const footer = ref<HTMLElement | null>(null)
provide(AREA_SIDEBAR_FOOTER_KEY, footer)

watchEffect((onCleanup) => onCleanup(trackAreaSidebar(props.area)))

function onOpenRequest(event: Event) {
  if (!(event instanceof CustomEvent)) return
  const detail: unknown = event.detail
  if (!detail || typeof detail !== 'object' || !('area' in detail)) return
  if (!isPhone.value || detail?.area !== props.area) return
  sheetOpen.value = true
}
onMounted(() => window.addEventListener(OPEN_AREA_SIDEBAR_EVENT, onOpenRequest))
onBeforeUnmount(() => window.removeEventListener(OPEN_AREA_SIDEBAR_EVENT, onOpenRequest))

watch(isPhone, (phone) => {
  if (!phone) sheetOpen.value = false
})

watch(
  () => route.fullPath,
  () => {
    sheetOpen.value = false
  },
)

// For a choice in the sheet that navigates: the sheet starts down at once, rather
// than once the next page has rendered.
defineExpose({ closeSheet: () => void (sheetOpen.value = false) })

watch(showSettings, (open) => {
  if (open) sheetOpen.value = false
})

type ScrollAreaInstance = ComponentPublicInstance & { viewportElement?: HTMLElement | null }
const scrollArea = ref<ScrollAreaInstance | null>(null)
const fadeTop = ref(false)
const fadeBottom = ref(false)
let viewport: HTMLElement | null = null
let resizeObserver: ResizeObserver | null = null

function updateFades() {
  fadeTop.value = !!viewport && viewport.scrollTop > 0
  fadeBottom.value =
    !!viewport && viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1
}

function bindViewport(next: HTMLElement | null) {
  if (viewport === next) return
  viewport?.removeEventListener('scroll', updateFades)
  resizeObserver?.disconnect()
  resizeObserver = null
  viewport = next
  if (viewport) {
    viewport.addEventListener('scroll', updateFades, { passive: true })
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateFades)
      resizeObserver.observe(viewport)
      if (viewport.firstElementChild) resizeObserver.observe(viewport.firstElementChild)
    }
  }
  updateFades()
}

watch(
  scrollArea,
  () => void nextTick(() => bindViewport(scrollArea.value?.viewportElement ?? null)),
  {
    flush: 'post',
  },
)
onBeforeUnmount(() => bindViewport(null))
</script>

<style scoped>
.area-sidebar-sheet :deep([data-slot='sidebar-item']) {
  @apply h-auto rounded-6 py-2.5 pr-1;
}
.area-sidebar-sheet :deep([data-slot='sidebar-section'] > .px-2) {
  @apply px-3;
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'] > :is(a, button)) {
  @apply pl-3;
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'] .ml-2) {
  @apply ml-3;
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'] svg),
.area-sidebar-sheet :deep([data-slot='sidebar-item'] [class*='lucide-']) {
  @apply size-[18px];
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'] .text-sm) {
  @apply text-base;
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'][data-state='active']) {
  @apply bg-surface-gray-2 shadow-none;
}
.area-sidebar-sheet :deep([data-slot='sidebar-item'][data-state='active'] .text-sm) {
  @apply font-semibold;
}
</style>
