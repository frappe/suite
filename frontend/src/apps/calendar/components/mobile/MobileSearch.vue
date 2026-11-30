<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex h-14 shrink-0 items-center gap-2 border-b border-outline-gray-1 px-3">
      <span class="lucide-search size-4 shrink-0 text-ink-gray-6" aria-hidden="true" />
      <input
        ref="field"
        v-model="text"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        :placeholder="__('Search')"
        :aria-label="__('Search events')"
        class="min-w-0 flex-1 self-stretch border-none bg-transparent text-base text-ink-gray-8 placeholder-ink-gray-4 focus:ring-0"
        @focus="showFilters = false"
      />
      <Button
        :variant="showFilters ? 'subtle' : 'ghost'"
        icon="lucide-sliders-horizontal"
        size="sm"
        :aria-label="__('Filters')"
        :aria-expanded="showFilters"
        @click="toggleFilters"
      />
    </div>

    <CalendarFilterBadges
      v-if="!showFilters"
      :badges="badges"
      clear-as-word
      @edit="editFilter"
      @remove="(key) => emit('removeFilter', key)"
      @clear="emit('clearFilters')"
    />

    <CalendarFilterPanel
      v-if="showFilters"
      :filter="filter"
      :account="account"
      :calendar-options="calendarOptions"
      :focus-field="fieldToFocus"
    />

    <div v-else class="min-h-0 flex-1 overflow-y-auto">
      <div role="status">
        <div v-if="emptyMessage" class="px-4.5 py-8 text-center text-base text-ink-gray-6">
          {{ emptyMessage }}
        </div>
      </div>
      <button
        v-for="row in rows"
        :key="row.id + (row.recurrence_id ?? '')"
        type="button"
        class="flex w-full items-center px-5 py-3 text-left"
        :class="isOpen(row) ? 'bg-surface-gray-2' : 'active:bg-surface-gray-2'"
        @click="emit('select', row)"
      >
        <CalendarSearchResult
          :result="row"
          :calendar-options="calendarOptions"
          :term="query"
          roomy
        />
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import CalendarFilterBadges from '@/apps/calendar/components/CommandPalette/CalendarFilterBadges.vue'
import CalendarFilterPanel from '@/apps/calendar/components/CommandPalette/CalendarFilterPanel.vue'
import CalendarSearchResult from '@/apps/calendar/components/CommandPalette/CalendarSearchResult.vue'
import type {
  CalendarFilterBadge,
  CalendarSearchFilter,
} from '@/apps/calendar/composables/useCalendarSearchFilters'
import { sameEvent, type EventIdentity } from '@/apps/calendar/utils/eventIdentity'

const props = defineProps<{
  query: string
  rows: any[]
  searching: boolean
  asked: boolean
  filter: CalendarSearchFilter
  badges: CalendarFilterBadge[]
  account: string
  calendarOptions: { label: string; value: string; description?: string; color?: string }[]
  openEvent?: EventIdentity | null
}>()

const emit = defineEmits<{
  'update:query': [string]
  removeFilter: [keyof CalendarSearchFilter]
  clearFilters: []
  select: [any]
}>()

const field = ref<HTMLInputElement | null>(null)
onMounted(() => field.value?.focus())

const text = ref(props.query)
watch(
  () => props.query,
  (query) => {
    if (query !== text.value) text.value = query
  },
)
watch(text, (value) => {
  if (value !== props.query) emit('update:query', value)
})

const showFilters = ref(false)
const fieldToFocus = ref('')
const toggleFilters = () => {
  showFilters.value = !showFilters.value
  if (!showFilters.value) fieldToFocus.value = ''
}
const editFilter = (key: string) => {
  fieldToFocus.value = key
  showFilters.value = true
}
watch(text, async () => {
  if (!showFilters.value) return
  showFilters.value = false
  await nextTick()
  field.value?.focus()
})

const isOpen = (row: any) => sameEvent(props.openEvent, row)

const emptyMessage = computed(() => {
  if (props.rows.length) return ''
  if (!props.asked) return __('Search events by name, organizer, or attendees.')
  if (props.searching) return __('Searching…')
  const words = props.query.trim()
  return words ? __('No results for "{0}"', [words]) : __('No results')
})
</script>
