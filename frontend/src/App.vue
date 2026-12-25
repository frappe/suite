<template>
  <FeedbackProvider>
    <ShellLayout
      :areas="registry.areas"
      :active-area="activeArea"
      :badges="registry.badges.value"
      :preload-area="preloadArea"
    >
      <router-view />
      <template #bell>
        <NotificationsBell />
      </template>
      <template #bell-tab>
        <NotificationsTab />
      </template>
    </ShellLayout>
    <DriveUploadTracker v-if="areaWork.showUploadTracker.value" />
  </FeedbackProvider>
</template>

<script setup lang="ts">
import { computed, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { DriveUploadTracker } from '@/apps/drive'
import {
  findArea,
  paletteSearchSources,
  useAppRegistry,
  useAreaWork,
} from '@/composition/appRegistry'
import { useFrappeAccountReturn } from '@/composition/frappeAccountReturn'
import { settingsGroups } from '@/composition/settings'
import { PALETTE_SEARCH_KEY, type AreaDefinition } from '@/platform/contracts'
import { defineAsyncWrapper, openLoadError } from '@/platform/load-failure'
import { pendingArea, preloadPage } from '@/router'
import { AREA_PROGRESS_KEY } from '@/shell/areaProgress'
import { SETTINGS_GROUPS_KEY } from '@/shell/settings/settings'

const route = useRoute()
const router = useRouter()
useFrappeAccountReturn(route, router)

const FeedbackProvider = defineAsyncWrapper(
  () => import('@/platform/feedback/onDemand').then(({ FeedbackProvider }) => FeedbackProvider),
  () => openLoadError(router, { errorRoute: 'app-load-error' }),
)
const ShellLayout = defineAsyncWrapper(() => import('@/shell/ShellLayout.vue'))
const NotificationsBell = defineAsyncWrapper(
  () => import('@/composition/notifications/NotificationsBell.vue'),
)
const NotificationsTab = defineAsyncWrapper(
  () => import('@/composition/notifications/NotificationsTab.vue'),
)
const registry = useAppRegistry()
const activeArea = computed(() => findArea(pendingArea.value ?? String(route.meta.area ?? '')))
const preloadArea = (area: AreaDefinition) => preloadPage(area.to)
provide(SETTINGS_GROUPS_KEY, settingsGroups)
provide(PALETTE_SEARCH_KEY, paletteSearchSources)
const areaWork = useAreaWork()
provide(AREA_PROGRESS_KEY, areaWork.progress)
</script>
