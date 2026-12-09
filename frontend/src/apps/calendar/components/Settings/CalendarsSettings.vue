<template>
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
    <div class="flex flex-col gap-8">
      <SettingsSection v-for="group in groups" :key="group.key" :title="group.title">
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
import { computed } from 'vue'

import CalendarModal from '@/apps/calendar/components/Modals/CalendarModal.vue'
import DeleteCalendarModal from '@/apps/calendar/components/Modals/DeleteCalendarModal.vue'
import { useCalendarActions } from '@/apps/calendar/composables/useCalendarActions'
import { useFrappeSite } from '@/apps/calendar/composables/useFrappeSite'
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
const frappeSite = useFrappeSite()
const groups = computed(() => {
  const { own, shared, frappe } = calendarsByOwner(calendars.data ?? [], store.accountId)
  return [
    { key: 'own', title: __('My calendars'), calendars: own },
    ...(shared.length ? [{ key: 'shared', title: __('Shared calendars'), calendars: shared }] : []),
    ...(frappe.length ? [{ key: 'frappe', title: frappeSite.value, calendars: frappe }] : []),
  ]
})
const { isMobile } = useScreenSize()
const buttonSize = computed(() => (isMobile.value ? 'md' : 'sm'))
const { selected, showEdit, showDelete, create, edit, canEdit, menuOptions, deleteSelected } =
  useCalendarActions()

const rowOptions = (calendar: CalendarRow) => menuOptions(calendar, { visibility: true })
</script>
