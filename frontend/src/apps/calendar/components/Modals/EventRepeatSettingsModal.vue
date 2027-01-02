<script setup lang="ts">
import { BottomSheet, Button, Dialog, FormControl, TabButtons } from 'frappe-ui'
import { computed, inject, reactive, watch, type Component } from 'vue'

import WeekdayPills from '@/apps/calendar/components/WeekdayPills.vue'
import { getRepeatMessage, type RecurrenceRule } from '@/apps/calendar/utils/format'
import { useScreenSize } from '@/composables/useScreenSize'
import { PHONE_ACTION } from '@/platform/phone-width'

const show = defineModel<boolean>({ required: true })
const { startDate, rRule } = defineProps<{
  startDate: string
  rRule?: Partial<RecurrenceRule> | null
}>()
const emit = defineEmits(['updateRecurrenceRule'])

const dayjs = inject<typeof import('dayjs')>('$dayjs')
if (!dayjs) throw new Error('Missing calendar date formatter')

const startDay = computed(() => dayjs(startDate).format('dd').toLowerCase())
const startWeekNumber = computed(() => Math.ceil(dayjs(startDate).date() / 7))

interface RepeatState {
  interval: number
  frequency: RecurrenceRule['frequency']
  end: string
  until: string
  count: number
  byDay: { day: string }[]
  repeatOn: string
}

const getDefaultRepeat = (): RepeatState => ({
  interval: 1,
  frequency: 'daily',
  end: ' ',
  until: dayjs().add(1, 'week').format('YYYY-MM-DD'),
  count: 10,
  byDay: startDay.value ? [{ day: startDay.value }] : [],
  repeatOn: 'day_of_month',
})

const setFrequency = (value: string | number) => {
  if (value === 'daily' || value === 'weekly' || value === 'monthly' || value === 'yearly')
    repeat.frequency = value
}

const parseRRule = (rule: Partial<RecurrenceRule>) => {
  const defaults = getDefaultRepeat()
  const frequency = rule.frequency ?? defaults.frequency
  const interval = rule.interval ?? 1

  let end = ' '
  let until = dayjs().add(1, 'week').format('YYYY-MM-DD')
  let count = 10

  if (rule.until) {
    end = 'On Date'
    until = dayjs(rule.until.replace(/Z$/, '')).format('YYYY-MM-DD')
  } else if (rule.count) {
    end = 'After Occurrences'
    count = rule.count
  }

  let byDay: { day: string }[] = []
  let repeatOn = 'day_of_month'

  if (frequency === 'weekly') {
    byDay = (rule.byDay ?? []).map((d) => ({ day: d.day }))
    if (!byDay.length) byDay = [{ day: startDay.value }]
  } else if (frequency === 'monthly') {
    if (rule.byMonthDay) {
      const val = Array.isArray(rule.byMonthDay) ? rule.byMonthDay[0] : rule.byMonthDay
      repeatOn = val === -1 ? 'last_day_of_month' : 'day_of_month'
    } else if (rule.byDay?.length) {
      const entry = rule.byDay[0]
      repeatOn = entry.nthOfPeriod === -1 ? 'last_day_of_week' : 'day_of_week'
    }
  }

  return { frequency, interval, end, until, count, byDay, repeatOn }
}

const getRepeat = () =>
  rRule && Object.keys(rRule).length ? parseRRule(rRule) : getDefaultRepeat()

const repeat = reactive({ ...getRepeat() })

const toggleDay = (day: string) => {
  const idx = repeat.byDay.findIndex((d) => d.day === day)
  if (idx === -1) repeat.byDay.push({ day })
  else repeat.byDay.splice(idx, 1)
}

watch(show, (val) => {
  if (val) Object.assign(repeat, getRepeat())
})

watch(
  () => repeat.frequency,
  (freq) => {
    if (freq === 'weekly' && !repeat.byDay.length) repeat.byDay = [{ day: startDay.value }]
  },
)

const monthlyRepeatOnOptions = computed(() => {
  const date = dayjs(startDate)
  const dayName = date.format('dddd')
  const ordinals = [__('First'), __('Second'), __('Third'), __('Fourth'), __('Fifth')]
  const daysInMonth = date.daysInMonth()

  const options = [{ label: __('{0} of Month', [date.format('Do')]), value: 'day_of_month' }]

  if (date.date() === daysInMonth)
    options.push({ label: __('Last day of month'), value: 'last_day_of_month' })

  options.push({
    label: __('{0} {1} of Month', [ordinals[startWeekNumber.value - 1], dayName]),
    value: 'day_of_week',
  })

  if (startWeekNumber.value === Math.ceil(daysInMonth / 7) || daysInMonth - date.date() < 7)
    options.push({ label: __('Last {0} of Month', [dayName]), value: 'last_day_of_week' })

  return options
})

const recurrenceRule = computed(() => {
  const rule: RecurrenceRule = { frequency: repeat.frequency, interval: repeat.interval }

  if (repeat.frequency === 'weekly' && repeat.byDay.length) {
    rule.byDay = repeat.byDay
  } else if (repeat.frequency === 'monthly') {
    if (repeat.repeatOn === 'day_of_week')
      rule.byDay = [{ day: startDay.value, nthOfPeriod: startWeekNumber.value }]
    else if (repeat.repeatOn === 'last_day_of_week')
      rule.byDay = [{ day: startDay.value, nthOfPeriod: -1 }]
    else if (repeat.repeatOn === 'day_of_month') rule.byMonthDay = [dayjs(startDate).date()]
    else if (repeat.repeatOn === 'last_day_of_month') rule.byMonthDay = [-1]
  }

  if (repeat.end === 'On Date') rule.until = `${repeat.until}T23:59:59`
  else if (repeat.end === 'After Occurrences') rule.count = repeat.count

  return rule
})

const WEEKDAYS = [
  { label: __('Sunday'), value: 'su' },
  { label: __('Monday'), value: 'mo' },
  { label: __('Tuesday'), value: 'tu' },
  { label: __('Wednesday'), value: 'we' },
  { label: __('Thursday'), value: 'th' },
  { label: __('Friday'), value: 'fr' },
  { label: __('Saturday'), value: 'sa' },
]

const FREQUENCIES = [
  { label: __('Day'), value: 'daily' },
  { label: __('Week'), value: 'weekly' },
  { label: __('Month'), value: 'monthly' },
  { label: __('Year'), value: 'yearly' },
]

const END_OPTIONS = [
  { label: __('Never'), value: ' ' },
  { label: __('On date'), value: 'On Date' },
  { label: __('After occurrences'), value: 'After Occurrences' },
]

const { isMobile } = useScreenSize()
const surface = computed((): Component => (isMobile.value ? BottomSheet : Dialog))

const DIALOG_OPTIONS = { title: __('Repeat') }

const apply = () => {
  emit('updateRecurrenceRule', recurrenceRule.value)
  show.value = false
}
</script>

<template>
  <component
    :is="surface"
    v-bind="DIALOG_OPTIONS"
    :open="show"
    @update:open="(value: boolean) => (show = value)"
  >
    <template #default>
      <div
        class="space-y-4"
        :class="isMobile && 'px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]'"
      >
        <div>
          <label class="mb-1.5 block text-xs text-ink-gray-5">{{ __('Repeat every') }}</label>
          <div class="flex gap-2.5">
            <FormControl v-model.number="repeat.interval" type="number" class="w-14 shrink-0" />
            <TabButtons
              :model-value="repeat.frequency"
              :options="FREQUENCIES"
              class="min-w-0 flex-1 [&>div]:w-full [&>div>[data-slot=tab-button]]:flex-1 [&_[data-slot=tab-button]>span]:w-full"
              @update:model-value="setFrequency"
            />
          </div>
        </div>

        <div v-if="repeat.frequency === 'weekly'">
          <label class="mb-1.5 block text-xs text-ink-gray-5">{{ __('On') }}</label>
          <WeekdayPills
            :days="WEEKDAYS"
            :selected="repeat.byDay.map((entry) => entry.day)"
            @toggle="toggleDay"
          />
        </div>

        <div v-else-if="repeat.frequency === 'monthly'">
          <label class="mb-1.5 block text-xs text-ink-gray-5">{{ __('On') }}</label>
          <FormControl v-model="repeat.repeatOn" type="select" :options="monthlyRepeatOnOptions" />
        </div>

        <div>
          <label class="mb-1.5 block text-xs text-ink-gray-5">{{ __('Ends') }}</label>
          <div class="grid grid-cols-2 items-center gap-2.5">
            <FormControl v-model="repeat.end" type="select" :options="END_OPTIONS" />
            <input
              v-if="isMobile && repeat.end === 'On Date'"
              v-model="repeat.until"
              type="date"
              class="w-full rounded-4 border-outline-gray-2 bg-surface-base px-2 py-1 text-p-base text-ink-gray-8 focus:border-outline-gray-3 focus:ring-0"
            />
            <FormControl
              v-else-if="repeat.end === 'On Date'"
              v-model="repeat.until"
              type="date"
              class="w-full"
            />
            <FormControl
              v-else-if="repeat.end === 'After Occurrences'"
              v-model.number="repeat.count"
              type="number"
              class="w-full"
            />
          </div>
        </div>

        <div
          class="flex items-start gap-2.5 border-t border-outline-gray-1 pt-3 text-p-sm text-ink-gray-8"
        >
          <span class="lucide-repeat mt-1 size-3.5 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ getRepeatMessage(recurrenceRule) }}</span>
        </div>
        <Button
          v-if="isMobile"
          class="mt-1 w-full"
          size="lg"
          :class="PHONE_ACTION"
          :label="__('Apply')"
          variant="solid"
          @click="apply"
        />
      </div>
    </template>
    <template v-if="!isMobile" #actions>
      <div class="flex justify-end">
        <Button :label="__('Apply')" variant="solid" @click="apply" />
      </div>
    </template>
  </component>
</template>
