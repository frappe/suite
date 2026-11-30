<template>
  <div ref="panel" class="min-h-0 flex-1 overflow-y-auto">
    <div class="space-y-4 p-4">
      <div data-field="calendar">
        <Select
          v-model="filter.calendar"
          v-model:open="calendarOpen"
          :label="__('Look in')"
          :options="calendarSelectOptions"
        >
          <template #item-prefix="{ item }">
            <span
              v-if="item.color"
              class="size-2.5 shrink-0 rounded-full"
              :style="{ background: eventColor(item.color) }"
            />
          </template>
        </Select>
      </div>
      <div data-field="organizer">
        <ContactCombobox v-model="filter.organizer" :account="account" :label="__('Organiser')" />
      </div>
      <div data-field="attendee">
        <ContactCombobox v-model="filter.attendee" :account="account" :label="__('Attendee')" />
      </div>
      <div class="flex space-x-4">
        <div data-field="after" class="w-full">
          <DatePicker
            v-model="filter.after"
            v-model:open="afterOpen"
            :label="__('From date')"
            :placeholder="__('Any date')"
            class="w-full"
          />
        </div>
        <div data-field="before" class="w-full">
          <DatePicker
            v-model="filter.before"
            v-model:open="beforeOpen"
            :label="__('To date')"
            :placeholder="__('Any date')"
            class="w-full"
          />
        </div>
      </div>
      <p class="text-p-xs text-ink-gray-5">
        {{
          __(
            'A date range finds the occurrence in it, rather than the series it belongs to — so picking one end fills the other.',
          )
        }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { DatePicker, Select } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import type { CalendarSearchFilter } from '@/apps/calendar/composables/useCalendarSearchFilters'
import { eventColor } from '@/apps/calendar/utils/color'
import ContactCombobox from '@/apps/mail/components/Controls/ContactCombobox.vue'

const props = defineProps<{
  filter: CalendarSearchFilter
  account: string
  focusField?: string
  calendarOptions: {
    label: string
    value: string
    description?: string
    color?: string
  }[]
}>()

const panel = ref<HTMLElement | null>(null)

const calendarOpen = ref(false)
const afterOpen = ref(false)
const beforeOpen = ref(false)

watch(
  () => props.focusField,
  async (field) => {
    if (!field) return
    await nextTick()
    const popover =
      field === 'calendar'
        ? calendarOpen
        : field === 'after'
          ? afterOpen
          : field === 'before'
            ? beforeOpen
            : undefined
    if (popover) {
      popover.value = true
      return
    }
    panel.value?.querySelector<HTMLElement>(`[data-field="${field}"] input`)?.focus()
  },
  { immediate: true },
)

const calendarSelectOptions = computed(() => [
  { label: __('All calendars'), value: '' },
  ...props.calendarOptions.map((option) => ({
    label: option.description ? `${option.label} · ${option.description}` : option.label,
    value: option.value,
    color: option.color,
  })),
])
</script>
