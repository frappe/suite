<template>
  <div
    v-if="events.length"
    class="flex flex-col transition-all duration-300 ease-in-out"
    :class="isCollapsed ? 'max-h-0 overflow-hidden py-0 opacity-0' : 'max-h-96 py-2 opacity-100'"
  >
    <div class="flex items-center justify-between px-2 py-1.5">
      <span class="truncate text-sm leading-4 text-ink-gray-5">{{ __('Upcoming events') }}</span>
      <span v-if="events.length > 3" class="shrink-0 text-sm text-ink-gray-4">
        {{ events.length }}
      </span>
    </div>
    <div class="-m-1 flex max-h-49 flex-col gap-1 overflow-y-auto p-1">
      <button
        v-for="event in events"
        :key="event.id + (event.recurrence_id ?? '')"
        type="button"
        class="flex w-full items-center gap-2.5 rounded-4 px-2 py-1.5 text-left transition-shadow"
        :class="
          isOpen(event)
            ? 'bg-surface-elevation-3 shadow-sm ring-1 ring-outline-gray-2'
            : 'hover:bg-surface-gray-2'
        "
        @click="emit('select', event, $event)"
      >
        <div
          class="w-0.5 shrink-0 self-stretch rounded-full"
          :style="{ backgroundColor: eventColor(event) }"
        />
        <div class="min-w-0 flex-1">
          <div class="truncate text-xs leading-4 text-ink-gray-5">{{ formatEventTime(event) }}</div>
          <div class="mt-0.5 truncate text-sm leading-4 text-ink-gray-8">
            {{ event.title || __('Untitled event') }}
          </div>
        </div>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts" generic="T extends UpcomingEventItem">
import type { UpcomingEventItem } from '@/apps/calendar/types/doctypes'
import dayjs from '@/apps/calendar/utils/dayjs'
import { isAllDayEvent } from '@/apps/calendar/utils/eventTime'

const DEFAULT_EVENT_COLOR = '#30a66d'

const {
  events,
  isCollapsed,
  isOpen = () => false,
  eventColor = (event: T) => event.calendars?.find((c) => c.color)?.color || DEFAULT_EVENT_COLOR,
} = defineProps<{
  events: T[]
  isCollapsed: boolean
  isOpen?: (event: T) => boolean
  eventColor?: (event: T) => string
}>()

const emit = defineEmits<{ select: [event: T, e: MouseEvent] }>()

const formatEventTime = (event: T) => {
  if (isAllDayEvent(event)) return __('All day')

  const start = dayjs(event.start)
  const end = start.add(dayjs.duration(event.duration || 'PT0S'))
  const sameMeridiem = start.format('A') === end.format('A')
  return `${start.format(sameMeridiem ? 'h:mm' : 'h:mm A')} – ${end.format('h:mm A')}`
}
</script>
