<template>
  <PhoneTabBar
    :label="__('Calendar')"
    :tabs
    :action="
      onCalendar && !route.query.event
        ? { label: __('Create'), icon: 'lucide-calendar-plus', onClick: () => (createOpen = true) }
        : undefined
    "
    :hidden="editing"
    :transition-name="showSettings ? undefined : 'calendar-tab-bar'"
  />
  <AdaptiveDropdown v-model:open="createOpen" :options="createOptions" />
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { usePhoneEventFormOpen } from '@/apps/calendar/composables/phoneEventForm'
import { userStore } from '@/apps/calendar/stores/user'
import { lastCalendarView } from '@/apps/calendar/utils/lastView'
import { routeForView, viewForRoute, viewIcon, viewLabel } from '@/apps/calendar/utils/mobileView'
import { openAreaSidebar } from '@/platform/area-sidebar'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { whenIdle } from '@/platform/idle'
import PhoneTabBar from '@/platform/phone-chrome/PhoneTabBar.vue'
import { useSession } from '@/platform/session'
import { showSettings } from '@/platform/settings'

const route = useRoute()
const router = useRouter()
const session = useSession()
const store = userStore()

const accountLabel = computed(
  () => session.user.value?.fullName || session.user.value?.id || __('Profile'),
)
const searching = computed(() => route.name === 'calendar-search')
const onProfile = computed(() => route.name === 'calendar-profile')
const onCalendar = computed(() => !searching.value && !onProfile.value)
const formOpen = usePhoneEventFormOpen()
const editing = computed(() => formOpen.value || !!(route.query.edit || route.query.new))

const returnRoute = () => lastCalendarView() ?? routeForView('agenda')
const currentView = computed(() => viewForRoute(onCalendar.value ? route.name : returnRoute()))

const openCalendar = () => {
  if (onCalendar.value) return openAreaSidebar('calendar')
  void router.push({ name: returnRoute(), params: { accountId: store.accountId } })
}
const openSearch = () => {
  if (searching.value) return
  void router.push({ name: 'calendar-search', params: { accountId: store.accountId } })
}
const openProfile = () => {
  if (onProfile.value) return
  void router.push({ name: 'calendar-profile', params: { accountId: store.accountId } })
}
onMounted(() =>
  whenIdle(() => void import('@/apps/calendar/pages/ProfileView.vue').catch(() => undefined), 3000),
)

const createOpen = ref(false)
const openCreate = (kind: string) => router.replace({ query: { ...route.query, new: kind } })
const createOptions = [
  { label: __('Event'), icon: 'lucide-calendar', onClick: () => openCreate('1') },
  { label: __('Time off'), icon: 'lucide-calendar-off', onClick: () => openCreate('time-off') },
]

const tabs = computed(() => [
  {
    key: 'calendar',
    label: viewLabel(currentView.value),
    icon: viewIcon(currentView.value),
    active: onCalendar.value,
    open: openCalendar,
  },
  {
    key: 'search',
    label: __('Search'),
    icon: 'lucide-search',
    active: searching.value,
    open: openSearch,
  },
  {
    key: 'profile',
    label: __('Settings'),
    avatar: { image: session.user.value?.avatar, label: accountLabel.value },
    active: onProfile.value,
    open: openProfile,
  },
])
</script>
