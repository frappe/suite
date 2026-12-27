<template>
  <GuestSurface v-if="showGuestSurface" :scroll="scrollOwner">
    <slot />
    <template v-if="guestProgressSlot" #uploads>
      <Button
        v-if="guestProgress"
        variant="ghost"
        :label="__('Uploads')"
        :tooltip="progressDetail(guestProgress)"
        @click="openGuestProgress"
      >
        <template #icon>
          <span class="relative grid size-4 place-items-center">
            <span class="lucide-upload size-4" aria-hidden="true" />
            <AreaProgressDot :progress="guestProgress" :label="__('Uploads')" />
          </span>
        </template>
      </Button>
    </template>
  </GuestSurface>

  <template v-else-if="resolvedFrame === 'shell'">
    <DesktopShell
      v-if="!isMobile"
      :scroll="scrollOwner === 'shell'"
      class="h-full suite-area-shell"
    >
      <template v-if="railShown" #rail>
        <Rail
          :areas="areas"
          :active-area="activeArea?.id"
          :badges="badges"
          :preload-area="preloadArea"
        >
          <template #bell><slot name="bell" /></template>
        </Rail>
      </template>
      <template #sidebar>
        <AreaSidebarTarget />
      </template>
      <ContentPane :scroll="scrollOwner">
        <UnavailableSurface
          v-if="unavailable"
          :title="unavailable.title"
          :reason="unavailable.reason"
          :next-step="unavailable.nextStep"
        />
        <slot v-else />
      </ContentPane>
    </DesktopShell>

    <MobileShell v-else class="h-full" :class="{ 'suite-page-phone-chrome': pageOwnsPhoneChrome }">
      <ContentPane :scroll="scrollOwner">
        <UnavailableSurface
          v-if="unavailable"
          :title="unavailable.title"
          :reason="unavailable.reason"
          :next-step="unavailable.nextStep"
        />
        <slot v-else />
      </ContentPane>
      <AccountSheet
        v-model:open="accountSheetOpen"
        :areas="accountSheetAreas(areas)"
        :active-area="activeNavArea"
        :badges="badges"
      />
      <template v-if="!pageOwnsPhoneChrome && !shellPhoneNavHidden" #nav>
        <div ref="phoneNav">
          <component
            :is="activeArea.phoneNav"
            v-if="activeArea?.phoneNav && activeArea.id === route.meta.area && !unavailable"
          />
          <MobileNav
            v-else
            :areas="areas"
            :active-area="activeArea?.id"
            @open-account="accountSheetOpen = true"
          >
            <template #bell-tab><slot name="bell-tab" /></template>
          </MobileNav>
        </div>
      </template>
    </MobileShell>
  </template>

  <slot v-else-if="resolvedFrame === 'none'" />

  <SuiteSettingsDialog
    v-if="showsAccountTools"
    v-model:open="showSettings"
    v-model:tab="settingsTab"
  />
  <SuiteCommandPalette v-if="showsAccountTools" :areas="areas" />
  <ShortcutsDialog v-model:open="shellShortcutsOpen" />
</template>

<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { Button, DesktopShell, MobileShell } from 'frappe-ui'
import { computed, defineAsyncComponent, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { AreaSidebarTarget } from '@/platform/area-sidebar'
import {
  owningAreaId,
  type AreaBadge,
  type AreaDefinition,
  type ScrollOwner,
  type ShellFrame,
} from '@/platform/contracts'
import { shellPhoneChromeRequested, shellPhoneNavHidden } from '@/platform/phone-chrome'
import { railHidden } from '@/platform/rail'
import { missingCapabilities, useSession } from '@/platform/session'
import { shellShortcutsOpen, ShortcutsDialog, useShortcutsKey } from '@/platform/shortcuts'
import { translate as __ } from '@/platform/translation'
import { accountSheetAreas } from '@/shell/accountMenu'
import AccountSheet from '@/shell/AccountSheet.vue'
import { progressDetail, useAreaProgress } from '@/shell/areaProgress'
import AreaProgressDot from '@/shell/AreaProgressDot.vue'
import ContentPane from '@/shell/ContentPane.vue'
import GuestSurface from '@/shell/GuestSurface.vue'
import MobileNav from '@/shell/MobileNav.vue'
import Rail from '@/shell/Rail.vue'
import { useReturnToSecurity } from '@/shell/settings/useReturnToSecurity'
import { settingsTab, showSettings } from '@/shell/settings/useSettingsDialog'
import { useTwoFactorReminder } from '@/shell/twoFactorReminder'
import { describeUnavailable } from '@/shell/unavailable'
import UnavailableSurface from '@/shell/UnavailableSurface.vue'
import { isMobile } from '@/shell/useIsMobile'

const props = defineProps<{
  areas: readonly AreaDefinition[]
  activeArea?: AreaDefinition
  badges: Readonly<Record<string, AreaBadge | undefined>>
  preloadArea?: (area: AreaDefinition) => void
}>()

defineSlots<{
  default?: () => unknown
  bell?: () => unknown
  'bell-tab'?: () => unknown
}>()

const route = useRoute()
const SuiteSettingsDialog = defineAsyncComponent(
  () => import('@/shell/settings/SuiteSettingsDialog.vue'),
)
const SuiteCommandPalette = defineAsyncComponent(() => import('@/shell/SuiteCommandPalette.vue'))
const session = useSession()
const showsAccountTools = computed(
  () =>
    session.status.value === 'authenticated' && !route.meta.onboarding && route.path !== '/login',
)
useReturnToSecurity(showsAccountTools)
const activeArea = computed(() => props.activeArea)
const activeNavArea = computed(() => owningAreaId(props.areas, activeArea.value?.id))
const railShown = computed(() => !railHidden.value)
useShortcutsKey()
const unavailable = computed(() => {
  const area = activeArea.value
  if (!area || session.status.value !== 'authenticated') return null
  if (route.meta.allowGuest === true) return null
  const missing = missingCapabilities(area.requires, session)
  return missing.length
    ? describeUnavailable(area.label(), missing, !!session.user.value?.is_mail_server_configured)
    : null
})
const showGuestSurface = computed(
  () =>
    session.status.value === 'guest' &&
    route.meta.allowGuest === true &&
    route.meta.frame !== 'none' &&
    typeof route.meta.area === 'string',
)
const areaProgress = useAreaProgress()
const guestProgressSlot = computed(() => showGuestSurface.value && route.meta.scroll !== 'content')
const guestProgress = computed(() => {
  const area = route.meta.area
  if (!guestProgressSlot.value || !area) return null
  return areaProgress?.progress(area) ?? null
})
function openGuestProgress() {
  const area = route.meta.area
  if (area) areaProgress?.open(area)
}
const resolvedFrame = computed<ShellFrame | null>(() => {
  if (showGuestSurface.value) return null
  if (unavailable.value) return 'shell'
  if (session.status.value === 'guest' && route.meta.allowGuest !== true) return null
  return route.meta.frame ?? 'none'
})
useTwoFactorReminder(() => resolvedFrame.value === 'shell')
const scrollOwner = computed<ScrollOwner>(() =>
  route.meta.scroll === 'content' ? 'content' : 'shell',
)
const phoneNav = useTemplateRef<HTMLElement>('phoneNav')
const setPhoneNavHeight = (height: number | null) =>
  height === null
    ? document.documentElement.style.removeProperty('--suite-phone-nav-height')
    : document.documentElement.style.setProperty('--suite-phone-nav-height', `${height}px`)
useResizeObserver(phoneNav, ([entry]) => {
  const checkedEventTarget = entry.target
  if (!(checkedEventTarget instanceof HTMLElement)) return
  return setPhoneNavHeight(entry ? checkedEventTarget.offsetHeight : null)
})
watch(phoneNav, (element) => {
  if (!element) setPhoneNavHeight(null)
})
onUnmounted(() => setPhoneNavHeight(null))

const pageOwnsPhoneChrome = computed(
  () =>
    route.meta.phoneChrome === 'page' &&
    unavailable.value === null &&
    !shellPhoneChromeRequested.value,
)

const accountSheetOpen = ref(false)
watch([() => route.fullPath, isMobile], () => {
  accountSheetOpen.value = false
})
</script>

<style scoped>
.suite-page-phone-chrome > :deep(div:first-child) {
  padding-top: 0;
}

.suite-area-shell
  :deep(
    [data-slot='desktop-shell-content']
      > [data-slot='scroll-area']
      > [data-slot='scroll-area-viewport']
      > div
  ) {
  display: flex;
  min-height: 100%;
  flex-direction: column;
}
</style>
