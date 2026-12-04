<template>
  <template v-if="found && page">
    <div class="border-t" />
    <div class="flex items-center gap-2.5 px-4.5 py-3">
      <span class="lucide-calendar-clock text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
      <button
        type="button"
        class="text-ink-gray-7 hover:text-ink-gray-9 min-w-0 truncate text-left text-sm hover:underline"
        @click="open"
      >
        {{ __('Booked through {0}', [found.page_title]) }}
      </button>
    </div>
  </template>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import { api, useQuery } from '@/api'
import { openBookingList } from '@/apps/calendar/composables/bookingList'
import { translate as __ } from '@/platform/translation'

const { eventId } = defineProps<{ eventId: string }>()
const emit = defineEmits<{ opened: [] }>()

const pages = useQuery(api.calendar.bookingPages.list, {})
const isHost = computed(() => !!pages.data?.length)
const lookup = useQuery(api.calendar.bookingPages.forEvent, () =>
  isHost.value && eventId ? { event: eventId } : false,
)
const found = computed(() => lookup.data?.[0])
const page = computed(() => pages.data?.find((row) => row.name === found.value?.page))

function open() {
  if (!page.value || !found.value) return
  openBookingList(page.value, found.value.booking)
  emit('opened')
}
</script>
