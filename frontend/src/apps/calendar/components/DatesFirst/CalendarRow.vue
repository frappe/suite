<template>
  <div class="flex h-9 items-center gap-3">
    <span class="lucide-calendar-days size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
    <dt class="flex-1 whitespace-nowrap text-base text-ink-gray-7">{{ __('Calendar') }}</dt>
    <!-- One calendar is no choice: it shows where the event goes, without a picker. -->
    <dd
      v-if="options.length === 1"
      class="flex min-w-0 shrink items-center gap-2 text-base text-ink-gray-7"
    >
      <span
        class="size-2.5 shrink-0 rounded-full"
        :style="{ background: eventColor(options[0]!.color) }"
      />
      <span class="truncate">{{ options[0]!.label }}</span>
    </dd>
    <dd v-else class="-me-[9px] flex min-w-0 shrink items-center">
      <FormSelect
        v-model="calendar"
        variant="ghost"
        :options
        :aria-label="__('Calendar')"
        class="w-auto min-w-0 max-w-48 [&_.grid]:grid-cols-[minmax(0,1fr)]"
      >
        <template #item-prefix="{ item }">
          <span
            class="size-2.5 shrink-0 rounded-full"
            :style="{ background: eventColor(item.color) }"
          />
        </template>
      </FormSelect>
    </dd>
  </div>
</template>

<script setup lang="ts">
import type { FormCalendarOption } from '@/apps/calendar/components/DatesFirst/formCalendar'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import { eventColor } from '@/apps/calendar/utils/color'

const { options } = defineProps<{ options: FormCalendarOption[] }>()
const calendar = defineModel<string>({ required: true })
</script>
