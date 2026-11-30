<template>
  <!-- The phone's search: a page of its own where the calendar would be, not the palette raised
       over it, laid out as Mail's is: the round field, the filters as chips under it, and the
       searches run last before anything is asked. The view owns the results and the sheet; this
       owns the asking, and hands a tap on a row back up, so a result opens where it was found. -->
  <div class="flex min-h-0 flex-1 flex-col">
    <PhoneSearchField
      v-model="text"
      :label="__('Search events')"
      @commit="remember"
      @clear="emit('update:query', '')"
    />

    <!-- One row that scrolls sideways. Calendar and Date open a menu, the people a sheet. -->
    <div class="shrink-0 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none]">
      <div class="flex w-max items-center gap-1.5">
        <AdaptiveDropdown :options="calendarChoices" :title="__('Calendar')">
          <Button v-bind="searchChip(!!filter.calendar)" class="max-w-56" :label="calendarLabel">
            <template #suffix><ChevronDown class="size-4 shrink-0" /></template>
          </Button>
        </AdaptiveDropdown>
        <Button
          v-for="person in people"
          :key="person.key"
          v-bind="searchChip(!!filter[person.key])"
          class="max-w-56"
          :label="person.label"
          @click="pickPerson(person.key)"
        >
          <template #suffix><ChevronDown class="size-4 shrink-0" /></template>
        </Button>
        <AdaptiveDropdown :options="dateChoices" :title="__('Date')">
          <Button v-bind="searchChip(!!filter.after)" :label="dateLabel">
            <template #suffix><ChevronDown class="size-4" /></template>
          </Button>
        </AdaptiveDropdown>
      </div>
    </div>

    <div ref="list" class="min-h-0 flex-1 overflow-y-auto">
      <PhoneSearchRecents
        v-if="!asked"
        :searches="recentSearches"
        :hint="__('Search events by name, organizer, or attendees.')"
        @run="runAgain"
        @forget="forgetSearch"
        @clear="clearRecentSearches"
      />
      <!-- Mounted whether or not it holds a message: a status region that appears with its first
           message is announced by some readers and not by others. -->
      <div role="status">
        <p v-if="emptyMessage" class="text-ink-gray-5 text-p-sm px-8 pt-16 text-center">
          {{ emptyMessage }}
        </p>
      </div>
      <!-- The row the palette lists a result as, with the row of the open sheet held on its
           ground, so the reader can see which one they are reading about. -->
      <div v-if="asked" class="pb-24">
        <button
          v-for="row in rows"
          :key="row.id + (row.recurrence_id ?? '')"
          type="button"
          class="flex w-full items-center px-5 py-3 text-left"
          :class="isOpen(row) ? 'bg-surface-gray-2' : 'active:bg-surface-gray-2'"
          @click="select(row)"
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

    <DateRangeSheet
      v-model:open="pickingRange"
      :held="heldRange"
      :modes="['between']"
      @pick="(dates) => setDates(dates.from, dates.to)"
    />
    <SearchPersonSheet
      v-model:open="pickingPerson"
      :title="personField === 'organizer' ? __('Organizer') : __('Attendee')"
      :typed-label="(typed: string) => __('Events with “{0}”', [typed])"
      :account
      :value="filter[personField]"
      @pick="(person?: string) => setFilter({ [personField]: person ?? '' })"
    />
  </div>
</template>

<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { ChevronDown } from 'lucide-vue-next'
import { computed, h, ref, useTemplateRef, watch } from 'vue'

import CalendarSearchResult from '@/apps/calendar/components/CommandPalette/CalendarSearchResult.vue'
import type { CalendarSearchFilter } from '@/apps/calendar/composables/useCalendarSearchFilters'
import { eventColor } from '@/apps/calendar/utils/color'
import dayjs from '@/apps/calendar/utils/dayjs'
import { sameEvent, type EventIdentity } from '@/apps/calendar/utils/eventIdentity'
import { SearchPersonSheet } from '@/apps/mail'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { hidePhoneBarsOnScroll } from '@/platform/phone-chrome'
import { searchChip, useRecentSearches, type RecentSearch } from '@/platform/phone-search'
import DateRangeSheet from '@/platform/phone-search/DateRangeSheet.vue'
import PhoneSearchField from '@/platform/phone-search/PhoneSearchField.vue'
import PhoneSearchRecents from '@/platform/phone-search/PhoneSearchRecents.vue'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  /** The words asked, as the URL carries them: the view owns them, so Back restores them. */
  query: string
  rows: any[]
  searching: boolean
  /** Whether anything has been asked at all, words or a filter, so an empty list can say why. */
  asked: boolean
  /** The filters, the view's own: a chip asks it to change them. */
  filter: CalendarSearchFilter
  account: string
  calendarOptions: { label: string; value: string; description?: string; color?: string }[]
  openEvent?: EventIdentity | null
}>()

const emit = defineEmits<{
  'update:query': [string]
  /** Filters changed by a chip, the rest left as they are. */
  setFilter: [Partial<CalendarSearchFilter>]
  select: [any]
}>()
const setFilter = (patch: Partial<CalendarSearchFilter>) => emit('setFilter', patch)

hidePhoneBarsOnScroll(useTemplateRef<HTMLElement>('list'))

// --- The field ---

// What is typed, run a moment after typing stops. The URL writes it back, so a Back that restores
// the search restores the field with it.
const text = ref(props.query)
watchDebounced(
  text,
  (typed) => {
    if (typed !== props.query) emit('update:query', typed)
  },
  { debounce: 300 },
)
watch(
  () => props.query,
  (query) => {
    if (query !== text.value) text.value = query
  },
)

// --- The chips ---

const calendarLabel = computed(() =>
  props.filter.calendar
    ? (props.calendarOptions.find((option) => option.value === props.filter.calendar)?.label ??
      __('Calendar'))
    : __('Calendar'),
)
// The dot the grid draws each calendar's events in, for the same reason the event form puts it
// beside one: the colour is how the reader knows it.
const dot = (color?: string) => () =>
  h('span', {
    class: 'm-1 size-2.5 shrink-0 rounded-full',
    style: { background: color ? eventColor(color) : undefined },
  })
const calendarChoices = computed(() => [
  {
    label: __('All calendars'),
    icon: 'lucide-calendar-days',
    selected: !props.filter.calendar,
    onClick: () => setFilter({ calendar: '' }),
  },
  ...props.calendarOptions.map((option) => ({
    label: option.label,
    selected: props.filter.calendar === option.value,
    slots: { prefix: dot(option.color) },
    onClick: () => setFilter({ calendar: option.value }),
  })),
])

type PersonField = 'organizer' | 'attendee'
// The field is kept after the sheet closes, so its title holds while it slides away.
const personField = ref<PersonField>('organizer')
const pickingPerson = ref(false)
const pickPerson = (field: PersonField) => {
  personField.value = field
  pickingPerson.value = true
}
const people = computed(() => [
  {
    key: 'organizer' as const,
    label: props.filter.organizer ? __('Organizer {0}', [props.filter.organizer]) : __('Organizer'),
  },
  {
    key: 'attendee' as const,
    label: props.filter.attendee ? __('Attendee {0}', [props.filter.attendee]) : __('Attendee'),
  },
])

// The search takes a closed range, both days in: a series answers as its occurrences only between
// two ends (see useCalendarSearchFilters). Events lie ahead as well as behind, so the presets look
// both ways.
const DAY = 'YYYY-MM-DD'
const presets = computed(() => {
  const today = dayjs()
  const range = (label: string, from: dayjs.Dayjs, to: dayjs.Dayjs) => ({
    label,
    after: from.format(DAY),
    before: to.format(DAY),
  })
  return [
    range(__('Today'), today, today),
    range(__('Next 7 days'), today, today.add(6, 'day')),
    range(__('Next 30 days'), today, today.add(29, 'day')),
    range(__('Last 30 days'), today.subtract(29, 'day'), today),
  ]
})
const preset = computed(() =>
  presets.value.find(
    (option) => option.after === props.filter.after && option.before === props.filter.before,
  ),
)
const day = (date: string) =>
  dayjs(date).format(dayjs(date).year() === dayjs().year() ? 'D MMM' : 'D MMM YYYY')
const rangeLabel = (after: string, before: string) =>
  after === before ? day(after) : `${day(after)} – ${day(before)}`
const dateLabel = computed(() =>
  !props.filter.after
    ? __('Date')
    : (preset.value?.label ?? rangeLabel(props.filter.after, props.filter.before)),
)
const setDates = (after: string, before: string) => setFilter({ after, before })
const pickingRange = ref(false)
const heldRange = computed(() => ({
  mode: 'between' as const,
  from: props.filter.after,
  to: props.filter.before,
  single: '',
}))
const dateChoices = computed(() => [
  { label: __('Any time'), selected: !props.filter.after, onClick: () => setDates('', '') },
  ...presets.value.map((option) => ({
    label: option.label,
    selected: preset.value === option,
    onClick: () => setDates(option.after, option.before),
  })),
  {
    label: __('Custom range'),
    selected: !!props.filter.after && !preset.value,
    onClick: () => (pickingRange.value = true),
  },
])

// --- Recent searches ---

const { recentSearches, rememberSearch, forgetSearch, clearRecentSearches } =
  useRecentSearches<RecentSearch>('calendar-recent-searches')

const FILTER_KEYS = ['calendar', 'organizer', 'attendee', 'after', 'before'] as const
// A search as its row names it: the words, then each filter as it reads on its chip.
const searchLabel = (words: string, filters: Record<string, string>) =>
  [
    words,
    filters.calendar &&
      (props.calendarOptions.find((option) => option.value === filters.calendar)?.label ??
        filters.calendar),
    filters.organizer && __('Organizer {0}', [filters.organizer]),
    filters.attendee && __('Attendee {0}', [filters.attendee]),
    filters.after && rangeLabel(filters.after, filters.before || filters.after),
  ]
    .filter(Boolean)
    .join(' · ')
// Kept when the search is committed to: the Search key, or opening a result. Not on every
// keystroke, which would keep every prefix on the way to the word that was meant.
const remember = () => {
  const filters = Object.fromEntries(
    FILTER_KEYS.flatMap((key) => (props.filter[key].trim() ? [[key, props.filter[key]]] : [])),
  )
  const words = text.value.trim()
  rememberSearch({ text: words, filters, label: searchLabel(words, filters) })
}
const runAgain = (recent: RecentSearch) => {
  setFilter(Object.fromEntries(FILTER_KEYS.map((key) => [key, recent.filters[key] ?? ''])))
  text.value = recent.text
  emit('update:query', recent.text)
}

const select = (row: (typeof props.rows)[number]) => {
  remember()
  emit('select', row)
}

/** Whether a row is the event the sheet is showing: see `sameEvent` for why not by row id. */
const isOpen = (row: any) => sameEvent(props.openEvent, row)

// What the list says when it has no rows: what is being searched for is quoted back, so "nothing"
// is plainly about that and not about the calendar.
const emptyMessage = computed(() => {
  if (!props.asked || props.rows.length) return ''
  if (props.searching) return __('Searching…')
  const words = props.query.trim()
  return words ? __('No results for "{0}"', [words]) : __('No results')
})
</script>
