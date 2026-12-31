<template>
  <FrappeRail class="suite-rail !w-14 !border-r !border-outline-gray-1 !p-0">
    <div
      class="mx-[11px] flex h-12 shrink-0 items-center justify-center self-stretch border-b border-outline-gray-1"
    >
      <WorkspaceMenu :areas="workspaceAreas" :name="workspaceName" :mark="workspaceMark" />
    </div>
    <div class="relative min-h-0 w-full flex-1">
      <ScrollArea
        ref="areaScroll"
        class="h-full w-full"
        viewport-class="px-[11px] pb-2.5 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <nav class="flex flex-col items-center gap-1" :aria-label="__('Areas')">
          <RailItem
            :label="__('Search')"
            :description="searchShortcut"
            :icon="SearchIcon"
            @click="root.paletteOpen = true"
          />
          <RailItem
            v-for="area in railAreas"
            :key="area.id"
            :area="area.id"
            :label="area.label()"
            :icon="area.icon"
            :to="area.to"
            :active="area.id === railArea"
            :badge="badges[area.id]?.count ?? 0"
            :badge-quiet="badges[area.id]?.quiet"
            :badge-parts="badges[area.id]?.parts"
            badge-style="dot"
            :badge-noun="area.badgeNoun?.()"
            :progress="areaProgress?.progress(area.id) ?? null"
            @click="openProgress(area.id)"
            @preload="props.preloadArea?.(area)"
          />
        </nav>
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

    <div class="flex shrink-0 flex-col items-center gap-1 px-[11px] pb-3 pt-2">
      <div class="rail-bell flex min-h-[34px]">
        <slot name="bell" />
      </div>
      <RailItem :label="__('Settings')" variant="ghost" @click="openSettings()">
        <span class="lucide-settings size-4" aria-hidden="true" />
      </RailItem>
      <AccountMenu rail :area="railAreaPath" />
    </div>
  </FrappeRail>
</template>

<script setup lang="ts">
import { SidebarRail as FrappeRail, ScrollArea } from 'frappe-ui'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type ComponentPublicInstance,
} from 'vue'

import { owningAreaId, type AreaBadge, type AreaDefinition } from '@/platform/contracts'
import { useWorkspace } from '@/platform/workspace'
import AccountMenu from '@/shell/AccountMenu.vue'
import { useAreaProgress } from '@/shell/areaProgress'
import RailItem from '@/shell/RailItem.vue'
import SearchIcon from '@/shell/SearchIcon.vue'
import { openSettings } from '@/shell/settings/useSettingsDialog'
import WorkspaceMenu from '@/shell/WorkspaceMenu.vue'
import { useRootStore } from '@/stores/root'

const props = defineProps<{
  areas: readonly AreaDefinition[]
  activeArea?: string
  badges: Readonly<Record<string, AreaBadge | undefined>>
  preloadArea?: (area: AreaDefinition) => void
}>()

const railAreas = computed(() =>
  props.areas.filter((area) => (area.placement ?? 'rail') === 'rail'),
)
const workspaceAreas = computed(() => props.areas.filter((area) => area.placement === 'workspace'))
const railArea = computed(() => owningAreaId(props.areas, props.activeArea))
const railAreaPath = computed(() => props.areas.find((area) => area.id === railArea.value)?.to)

defineSlots<{ bell?: () => unknown }>()

const suiteLogo = '/assets/suite/frontend/logo.svg'
const { workspaceName, workspaceLogo } = useWorkspace()
const workspaceMark = computed(() => workspaceLogo.value || (workspaceName.value ? '' : suiteLogo))
const areaProgress = useAreaProgress()
const root = useRootStore()
const searchShortcut = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'

function openProgress(area: string) {
  if (areaProgress?.progress(area)) areaProgress.open(area)
}

type ScrollAreaInstance = ComponentPublicInstance & {
  viewportElement?: HTMLElement | null
}

const areaScroll = ref<ScrollAreaInstance | null>(null)
const fadeTop = ref(false)
const fadeBottom = ref(false)
let viewport: HTMLElement | null = null
let resizeObserver: ResizeObserver | null = null

function updateFades() {
  if (!viewport) return
  fadeTop.value = viewport.scrollTop > 0
  fadeBottom.value = viewport.scrollTop + viewport.clientHeight < viewport.scrollHeight - 1
}

function bindViewport(next: HTMLElement | null) {
  if (viewport === next) return
  viewport?.removeEventListener('scroll', updateFades)
  resizeObserver?.disconnect()
  viewport = next
  if (viewport) {
    viewport.addEventListener('scroll', updateFades, { passive: true })
    resizeObserver = new ResizeObserver(updateFades)
    resizeObserver.observe(viewport)
    if (viewport.firstElementChild) resizeObserver.observe(viewport.firstElementChild)
  }
  updateFades()
}

onMounted(() => void nextTick(() => bindViewport(areaScroll.value?.viewportElement ?? null)))
watch(
  areaScroll,
  () => void nextTick(() => bindViewport(areaScroll.value?.viewportElement ?? null)),
)
onBeforeUnmount(() => bindViewport(null))
</script>

<style scoped>
.suite-rail :deep([data-slot='sidebar-rail-item']),
.rail-bell > :deep(button) {
  width: 34px;
  height: 34px;
}
.suite-rail :deep([data-slot='sidebar-rail-item'][data-state='inactive']),
.rail-bell > :deep(button:not([aria-expanded='true'])) {
  color: var(--ink-gray-5);
}
.suite-rail :deep([data-slot='sidebar-rail-item'][data-state='inactive']:hover),
.rail-bell > :deep(button:not([aria-expanded='true']):hover) {
  color: var(--ink-gray-7);
}
</style>
