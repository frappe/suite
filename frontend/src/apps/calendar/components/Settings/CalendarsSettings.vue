<template>
  <!-- The page's one action, New, sits in its header, or in the bar on a phone, as every list
       tab's does (Mail's Folders). -->
  <SettingsPage :title="__('Calendars')">
    <template #actions>
      <Button
        icon-left="lucide-plus"
        :label="isMobile ? __('New') : __('New calendar')"
        :variant="isMobile ? 'ghost' : 'subtle'"
        :size="buttonSize"
        @click="create"
      />
    </template>
    <!-- The account's own calendars, then those shared with it, as the sidebar lists them -->
    <div class="flex flex-col gap-8">
      <SettingsSection v-for="group in groups" :key="group.key" :title="group.title">
        <!-- Rows as tall as a phone's other settings rows there, so each is an easy tap. Show or
             Hide is on every row's menu, read-only ones included: the sidebar does it on a tap of
             the row, and this page is the phone's other way in. -->
        <div v-if="group.calendars.length" class="mt-2">
          <SettingsListRow
            v-for="calendar in group.calendars"
            :key="calendar.name"
            :title="calendar._name ?? ''"
            :options="rowOptions(calendar)"
            :openable="canEdit(calendar)"
            @open="edit(calendar)"
          >
            <span class="flex min-w-0 flex-1 items-center gap-2 py-2 max-sm:gap-3 max-sm:py-3">
              <!-- Dimmed when its events aren't drawn, as the sidebar dims it -->
              <span
                class="size-2.5 shrink-0 rounded-full"
                :class="!calendar.visible && 'opacity-30'"
                :style="{ background: eventColor(calendarColor(calendars.data, calendar.name)) }"
              />
              <span
                class="truncate text-base"
                :class="calendar.visible ? 'text-ink-gray-8' : 'text-ink-gray-4'"
              >
                {{ calendar._name }}
              </span>
              <!-- Beside the name, where every list in Settings keeps what it says of a row. Not
                   Read-only: most of what is shared is, and the section already says whose it is. -->
              <Badge v-if="calendar.default" :label="__('Default')" size="sm" class="shrink-0" />
              <Badge v-if="!calendar.visible" :label="__('Hidden')" size="sm" class="shrink-0" />
            </span>
          </SettingsListRow>
        </div>
      </SettingsSection>
    </div>

    <CalendarModal v-model="showEdit" :calendar="selected" @delete="deleteSelected" />
    <DeleteCalendarModal v-model="showDelete" :calendar="selected" />
  </SettingsPage>
</template>

<script setup lang="ts">
import { Badge, Button } from 'frappe-ui'
import { Eye, EyeOff } from 'lucide-vue-next'
import { computed } from 'vue'

import CalendarModal from '@/apps/calendar/components/Modals/CalendarModal.vue'
import DeleteCalendarModal from '@/apps/calendar/components/Modals/DeleteCalendarModal.vue'
import { useCalendarActions } from '@/apps/calendar/composables/useCalendarActions'
import { userStore } from '@/apps/calendar/stores/user'
import { calendarColor, calendarsByOwner, type CalendarRow } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import { useScreenSize } from '@/composables/useScreenSize'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import SettingsSection from '@/platform/settings/SettingsSection.vue'
import { translate as __ } from '@/platform/translation'

const store = userStore()
const { calendars } = store
// Shared only when something is: an empty section would say nothing.
const groups = computed(() => {
  const { own, shared } = calendarsByOwner(calendars.data ?? [], store.accountId)
  return [
    { key: 'own', title: __('My calendars'), calendars: own },
    ...(shared.length ? [{ key: 'shared', title: __('Shared calendars'), calendars: shared }] : []),
  ]
})
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))
const {
  selected,
  showEdit,
  showDelete,
  create,
  edit,
  canEdit,
  toggleVisible,
  menuOptions,
  deleteSelected,
} = useCalendarActions()

const rowOptions = (calendar: CalendarRow) => {
  // Edit first, where a phone's tap on the row lands, then Show or Hide, then the rest
  const [editOption, ...rest] = menuOptions(calendar)
  return [
    editOption,
    {
      label: calendar.visible ? __('Hide') : __('Show'),
      icon: calendar.visible ? EyeOff : Eye,
      onClick: () => toggleVisible(calendar),
    },
    ...rest,
  ]
}
</script>
