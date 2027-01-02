<template>
  <div ref="panel" class="min-h-0 flex-1 overflow-y-auto">
    <div class="space-y-4 p-4">
      <div data-field="calendar">
        <Select
          v-model:open="calendarOpen"
          :model-value="filter.calendar"
          :label="__('Look in')"
          :options="calendarSelectOptions"
          @update:model-value="patch('calendar', typeof $event === 'string' ? $event : '')"
        >
          <template #item-prefix="{ item }">
            <CalendarColorDot v-if="item.color" :color="item.color" />
          </template>
        </Select>
      </div>
      <div data-field="organizer">
        <ContactCombobox
          :model-value="filter.organizer"
          :account="account"
          :label="__('Organiser')"
          @update:model-value="patch('organizer', $event)"
        />
      </div>
      <div data-field="attendee">
        <ContactCombobox
          :model-value="filter.attendee"
          :account="account"
          :label="__('Attendee')"
          @update:model-value="patch('attendee', $event)"
        />
      </div>
      <div class="flex space-x-4">
        <div data-field="after" class="w-full">
          <DatePicker
            :model-value="filter.after"
            v-model:open="afterOpen"
            :label="__('From date')"
            :placeholder="__('Any date')"
            class="w-full"
            @update:model-value="patch('after', $event)"
          />
        </div>
        <div data-field="before" class="w-full">
          <DatePicker
            :model-value="filter.before"
            v-model:open="beforeOpen"
            :label="__('To date')"
            :placeholder="__('Any date')"
            class="w-full"
            @update:model-value="patch('before', $event)"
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

import CalendarColorDot from '@/apps/calendar/components/CalendarColorDot.vue'
import type { CalendarSearchFilter } from '@/apps/calendar/composables/useCalendarSearchFilters'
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

const emit = defineEmits<{
  patch: [changes: Partial<CalendarSearchFilter>]
}>()

const patch = <K extends keyof CalendarSearchFilter>(key: K, value: CalendarSearchFilter[K]) => {
  emit('patch', { [key]: value })
}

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
