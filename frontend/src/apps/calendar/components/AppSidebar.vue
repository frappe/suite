<script setup lang="ts">
import { useNow, useStorage } from '@vueuse/core'
import { Button, SidebarItem, SidebarSection, Tooltip } from 'frappe-ui'
import { Ellipsis } from 'lucide-vue-next'
import { computed, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BookingPagesSection from '@/apps/calendar/components/BookingPages/BookingPagesSection.vue'
import MiniMonth from '@/apps/calendar/components/MiniMonth.vue'
import CalendarModal from '@/apps/calendar/components/Modals/CalendarModal.vue'
import DeleteCalendarModal from '@/apps/calendar/components/Modals/DeleteCalendarModal.vue'
import UpcomingEvents from '@/apps/calendar/components/UpcomingEvents.vue'
import { useCalendarActions } from '@/apps/calendar/composables/useCalendarActions'
import { userStore } from '@/apps/calendar/stores/user'
import { calendarLabel, calendarsByOwner, type CalendarRow } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import dayjs from '@/apps/calendar/utils/dayjs'
import {
  MOBILE_VIEWS,
  routeDate,
  routeForView,
  viewForRoute,
  viewIcon,
  viewLabel,
  type MobileView,
} from '@/apps/calendar/utils/mobileView'
import { isTimeOff } from '@/apps/calendar/utils/timeOff'
import { AccountSwitcher, AreaSidebar, AreaSidebarFooter } from '@/platform/area-sidebar'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'

const { events, selectedEvent, isMobile } = defineProps<{
  isMobile: boolean
  month?: number
  year?: number
  day?: number
  events?: any[]
  selectedEvent?: any
  calendarColor: (calendar: string) => string
}>()

const emit = defineEmits<{
  selectDate: [date: Date]
  selectEvent: [event: any, e: MouseEvent]
}>()

const dotStyle = (color: string) => ({ background: eventColor(color) })

const calendarGroups = computed(() => {
  const { own, shared } = calendarsByOwner(store.calendars.data ?? [], store.accountId)
  return [
    { key: 'mine', label: __('My calendars'), calendars: own },
    ...(shared.length ? [{ key: 'shared', label: __('Shared calendars'), calendars: shared }] : []),
  ]
})

const collapsedSections = useStorage<string[]>('calendar-collapsed-sections', [])
const setSectionCollapsed = (key: string, collapsed: boolean) =>
  (collapsedSections.value = collapsed
    ? [...collapsedSections.value, key]
    : collapsedSections.value.filter((k) => k !== key))

const ownerName = (calendar: CalendarRow) =>
  calendar.account === store.accountId
    ? ''
    : (user.data.all_accounts.find((a) => a.id === calendar.account)?._name ?? '')

const now = useNow({ interval: 30_000 })

const upcoming = computed(() => {
  const current = dayjs(now.value)
  const today = current.format('YYYY-MM-DD')
  return (events || [])
    .filter((event) => {
      if (event.status === 'Cancelled' || event.isDeclined || isTimeOff(event)) return false
      if (event.fromDate > today || event.toDate < today) return false
      return event.isAllDay || dayjs(`${event.toDate} ${event.toTime}`).isAfter(current)
    })
    .sort((a, b) => `${a.fromDate} ${a.fromTime}`.localeCompare(`${b.fromDate} ${b.fromTime}`))
})

const isOpen = (event: any) =>
  !!selectedEvent &&
  selectedEvent.id === event.id &&
  (selectedEvent.recurrence_id ?? '') === (event.recurrence_id ?? '')

const eventDotColor = (event: any) => eventColor(event.color)

const route = useRoute()
const router = useRouter()
const store = userStore()

const user = inject('$user')

const subtitle = computed(() => {
  const currentAccount = user.data.accounts.find((a) => a.id === store.accountId)
  if (!currentAccount || currentAccount.is_personal) return user.data.full_name
  return currentAccount._name
})

const calendarActions = useCalendarActions()
const {
  selected: selectedCalendar,
  showEdit: showCalendarModal,
  showDelete: showDeleteCalendar,
} = calendarActions

const switchAccount = (accountId: string) =>
  router.push({ name: route.name, params: { ...route.params, accountId } })

const onCalendar = computed(
  () => route.name !== 'calendar-search' && route.name !== 'calendar-profile',
)
const currentView = computed<MobileView>(() => viewForRoute(route.name))
const isCurrentView = (view: MobileView) => onCalendar.value && view === currentView.value

const addTimeOff = () => {
  const day = routeDate(route.params)
  const query = onCalendar.value ? { ...route.query } : {}
  query.new = 'time-off'
  router.push({
    name: onCalendar.value ? route.name! : routeForView(currentView.value),
    params: {
      accountId: store.accountId,
      year: String(day.year()),
      month: String(day.month() + 1),
      day: String(day.date()),
    },
    query,
  })
}

const selectView = (view: MobileView) => {
  if (onCalendar.value && view === currentView.value) return
  const day = routeDate(route.params)
  router.push({
    name: routeForView(view),
    params: {
      accountId: store.accountId,
      year: String(day.year()),
      month: String(day.month() + 1),
      day: String(day.date()),
    },
    query: onCalendar.value ? route.query : {},
  })
}
</script>

<template>
  <AreaSidebar area="calendar" :title="__('Calendar')" :sheet-title="false" sheet-flush>
    <AccountSwitcher
      v-if="!isMobile"
      :accounts="user.data.accounts"
      :active-id="store.accountId"
      :label="subtitle"
      @select="switchAccount"
    />

    <template v-if="isMobile">
      <div class="grid grid-cols-4 gap-2 pt-1">
        <button
          v-for="view in MOBILE_VIEWS"
          :key="view"
          type="button"
          class="flex flex-col items-center gap-2 rounded-6 py-2 text-center"
          :class="isCurrentView(view) ? 'text-ink-gray-9' : 'text-ink-gray-7'"
          :aria-current="isCurrentView(view) ? 'true' : undefined"
          @click="selectView(view)"
        >
          <span
            class="grid size-12 place-items-center rounded-4"
            :class="
              isCurrentView(view)
                ? 'bg-surface-gray-10 text-ink-base'
                : 'bg-surface-gray-2 active:bg-surface-gray-3'
            "
          >
            <component
              :is="viewIcon(view)"
              class="size-6 shrink-0"
              :class="isCurrentView(view) ? '[stroke-width:1.75]' : '[stroke-width:1.5]'"
            />
          </span>
          <span
            class="text-sm leading-none"
            :class="isCurrentView(view) ? '!font-semibold' : '!font-medium'"
          >
            {{ viewLabel(view) }}
          </span>
        </button>
      </div>
      <div class="-mx-3 mt-3 border-t" />
      <button
        type="button"
        class="mt-2 flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base text-ink-gray-8 active:bg-surface-gray-1"
        @click="addTimeOff"
      >
        <span class="lucide-calendar-off size-[18px] shrink-0 text-ink-gray-6" aria-hidden="true" />
        <span class="flex-1 truncate text-left">{{ __('Add time off') }}</span>
      </button>
      <template v-for="group in calendarGroups" :key="group.key">
        <div class="text-ink-gray-5 relative px-3 pb-1 pt-3 text-sm">
          {{ group.label }}
          <button
            v-if="group.key === 'mine'"
            type="button"
            class="text-ink-gray-5 absolute right-2 top-3 flex size-4 items-center justify-center after:absolute after:-inset-3"
            :aria-label="__('New calendar')"
            @click="calendarActions.create"
          >
            <span class="lucide-plus size-3.5" aria-hidden="true" />
          </button>
        </div>
        <div class="flex flex-col gap-0.5">
          <button
            v-for="calendar in group.calendars"
            :key="calendar.name"
            type="button"
            class="flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base text-ink-gray-8 active:bg-surface-gray-1"
            :aria-pressed="!!calendar.visible"
            @click="calendarActions.toggleVisible(calendar)"
          >
            <span class="grid size-[18px] shrink-0 place-items-center">
              <span
                class="size-2.5 rounded-full transition-opacity"
                :class="!calendar.visible && 'opacity-30'"
                :style="dotStyle(calendarColor(calendar.name))"
              />
            </span>
            <span class="flex-1 truncate text-left" :class="!calendar.visible && 'text-ink-gray-4'">
              {{ calendarLabel(calendar).label }}
            </span>
          </button>
        </div>
      </template>
    </template>

    <div v-if="!isMobile && month != null && year != null" class="my-3">
      <MiniMonth
        :month
        :year
        :calendar-color="calendarColor"
        :selected="day != null ? new Date(year, month, day) : undefined"
        @select="(date) => emit('selectDate', date)"
      />
    </div>
    <template v-if="!isMobile">
      <div v-for="group in calendarGroups" :key="group.key" class="relative mt-4">
        <Tooltip v-if="group.key === 'mine'" :text="__('New calendar')">
          <button
            type="button"
            class="text-ink-gray-5 hover:text-ink-gray-8 absolute right-2 top-1.5 z-10 flex size-4 items-center justify-center"
            :aria-label="__('New calendar')"
            @click="calendarActions.create"
          >
            <span class="lucide-plus size-3.5" aria-hidden="true" />
          </button>
        </Tooltip>
        <SidebarSection
          :label="group.label"
          :collapsible="group.key !== 'mine'"
          :collapsed="group.key !== 'mine' && collapsedSections.includes(group.key)"
          class="!mt-0"
          @update:collapsed="(collapsed) => setSectionCollapsed(group.key, collapsed)"
        >
          <SidebarItem
            v-for="calendar in group.calendars"
            :key="calendar.name"
            :label="calendar._name"
            :on-click="() => calendarActions.toggleVisible(calendar)"
          >
            <template #prefix>
              <span class="grid size-4 place-items-center">
                <span
                  class="size-2.5 rounded-full transition-opacity"
                  :class="!calendar.visible && 'opacity-30'"
                  :style="dotStyle(calendarColor(calendar.name))"
                />
              </span>
            </template>
            <Tooltip :text="calendarLabel(calendar).email || ownerName(calendar)" side="right">
              <span class="truncate text-sm" :class="!calendar.visible && 'text-ink-gray-4'">
                {{ calendarLabel(calendar).label }}
              </span>
            </Tooltip>
            <template #suffix>
              <AdaptiveDropdown
                v-if="calendarActions.hasMenuOptions(calendar)"
                :options="calendarActions.menuOptions(calendar)"
                :title="calendarLabel(calendar).label"
              >
                <Button
                  variant="ghost"
                  class="[&:not([data-state=open])]:!bg-transparent data-[state=open]:!bg-surface-gray-3"
                  :aria-label="__('Calendar options')"
                  @click.stop
                >
                  <template #icon>
                    <Ellipsis
                      class="size-4 text-ink-gray-6 opacity-0 group-hover/sidebar-item:opacity-100 group-focus-within/sidebar-item:opacity-100 group-has-[button[data-state=open]]/sidebar-item:opacity-100 [@media(hover:none)]:opacity-100"
                    />
                  </template>
                </Button>
              </AdaptiveDropdown>
            </template>
          </SidebarItem>
        </SidebarSection>
      </div>
    </template>

    <BookingPagesSection
      :is-mobile
      :collapsed="collapsedSections.includes('booking-pages')"
      @update:collapsed="(collapsed) => setSectionCollapsed('booking-pages', collapsed)"
    />

    <AreaSidebarFooter v-if="!isMobile">
      <UpcomingEvents
        :events="upcoming"
        :is-collapsed="false"
        :is-open
        :event-color="eventDotColor"
        @select="(event, e) => emit('selectEvent', event, e)"
      />
    </AreaSidebarFooter>
  </AreaSidebar>
  <CalendarModal
    v-model="showCalendarModal"
    :calendar="selectedCalendar"
    @delete="calendarActions.deleteSelected"
  />
  <DeleteCalendarModal v-model="showDeleteCalendar" :calendar="selectedCalendar" />
</template>
