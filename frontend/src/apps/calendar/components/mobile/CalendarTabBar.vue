<template>
  <!-- Calendar's own bottom bar on a phone, where Calendar is an app of its own, as Mail's is:
       the view you are on, Search, and Settings, on the island Mail's floats on. No other apps
       here: each is its own. New event is the round button over it, where Mail's Compose is. -->
  <PhoneTabBar
    :label="__('Calendar')"
    :tabs
    :action="
      onCalendar && !route.query.event
        ? { label: __('New event'), icon: 'lucide-calendar-plus', onClick: openCreate }
        : undefined
    "
    :hidden="editing"
    :transition-name="showSettings ? undefined : 'calendar-tab-bar'"
  />
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { usePhoneEventFormOpen } from '@/apps/calendar/composables/phoneEventForm'
import { userStore } from '@/apps/calendar/stores/user'
import { lastCalendarView } from '@/apps/calendar/utils/lastView'
import { routeForView, viewForRoute, viewIcon, viewLabel } from '@/apps/calendar/utils/mobileView'
import { openAreaSidebar } from '@/platform/area-sidebar'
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
// The event form covers the whole screen, the bar with it. The detail sheet (?event=) rises over
// the bar, so only the button steps aside for it.
const formOpen = usePhoneEventFormOpen()
const editing = computed(() => formOpen.value || !!(route.query.edit || route.query.new))

// Off the calendar the tab names the view a tap goes back to: the one it was left in.
const returnRoute = () => lastCalendarView() ?? routeForView('agenda')
const currentView = computed(() => viewForRoute(onCalendar.value ? route.name : returnRoute()))

// Tapped on the calendar, it opens the sheet with the views and the calendars, as Mail's folder tab
// opens its folders.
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
// The Settings tab's page loads while Calendar is idle, so the tab opens without waiting for its
// code. The route loads the same module, so it is fetched once. A failed load is tried again on the
// tap.
onMounted(() =>
  whenIdle(() => void import('@/apps/calendar/pages/ProfileView.vue').catch(() => undefined), 3000),
)

// Creating is a query the calendar view answers, the way Mail's compose is a route.
const openCreate = () => router.replace({ query: { ...route.query, new: '1' } })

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
