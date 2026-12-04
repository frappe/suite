<template>
  <AdaptiveDialog
    v-model:open="open"
    :title="__('Time off')"
    size="sm"
    :actions="[{ label: __('Save'), variant: 'solid', disabled: !!problem, onClick: save }]"
  >
    <div class="text-ink-gray-8 flex flex-col gap-4">
      <Switch v-model="form.isAllDay" :label="__('All day')" />
      <div v-for="side in SIDES" :key="side.key" class="flex flex-col gap-1.5">
        <span class="text-ink-gray-5 text-xs">{{ side.label }}</span>
        <div class="flex gap-2">
          <FormControl
            v-model="form[side.date]"
            type="date"
            format="MMM D, YYYY"
            class="min-w-0 flex-[7]"
            :aria-label="side.dateLabel"
          />
          <FormControl
            v-if="!form.isAllDay"
            v-model="form[side.time]"
            type="time"
            :interval="15"
            format="h:mm A"
            class="min-w-0 flex-[6]"
            :aria-label="side.timeLabel"
          />
        </div>
      </div>
      <FormControl
        v-if="calendarOptions.length > 1"
        v-model="calendar"
        type="select"
        :label="__('Calendar')"
        :options="calendarOptions"
      >
        <template #item-prefix="{ item }">
          <span
            class="size-2.5 shrink-0 rounded-full"
            :style="{ background: eventColor(item.color) }"
          />
        </template>
      </FormControl>
      <p class="text-p-sm" :class="problem ? 'text-ink-red-4' : 'text-ink-gray-5'">
        {{ problem ?? __('You show as busy, so nobody can book you then.') }}
      </p>
    </div>
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { FormControl, Switch, toast } from 'frappe-ui'
import { computed, reactive, ref, watch } from 'vue'

import { api, useMutation } from '@/api'
import { userStore } from '@/apps/calendar/stores/user'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import dayjs from '@/apps/calendar/utils/dayjs'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import { endFollowingStart, startBeforeEnd } from '@/apps/calendar/utils/eventWrite'
import {
  timeOffFormOf,
  timeOffInput,
  timeOffProblem,
  type TimeOffEvent,
  type TimeOffForm,
  type TimeOffProblem,
} from '@/apps/calendar/utils/timeOff'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

const open = defineModel<boolean>('open', { required: true })
interface TimeOffRow extends TimeOffEvent {
  id: string
  uid: string
  account: string
  title?: string
  organizer?: string | null
  description?: string | null
  event_id?: string
  master_id?: string
  calendars?: { calendar_id: string }[]
}

const { day, event = null } = defineProps<{ day: Date; event?: TimeOffRow | null }>()
const emit = defineEmits<{ saved: [] }>()

const SIDES = [
  {
    key: 'from',
    label: __('From'),
    date: 'startDate',
    time: 'startTime',
    dateLabel: __('First day'),
    timeLabel: __('Start time'),
  },
  {
    key: 'to',
    label: __('To'),
    date: 'endDate',
    time: 'endTime',
    dateLabel: __('Last day'),
    timeLabel: __('End time'),
  },
] as const

const store = userStore()

const form = reactive<TimeOffForm>({
  startDate: '',
  startTime: '09:00',
  endDate: '',
  endTime: '17:00',
  isAllDay: true,
})
const calendar = ref('')
let previousStart = { date: '', time: '' }

const account = computed<string>(() => event?.account ?? store.accountId)

const calendarOptions = computed(() =>
  destinationOptions(store.calendarOptions, calendar.value).filter(
    (option) => option.account === account.value,
  ),
)

watch(
  open,
  (opened) => {
    if (!opened) return
    if (event) {
      Object.assign(form, timeOffFormOf(event))
      calendar.value = `${event.account}|${event.calendars?.[0]?.calendar_id ?? ''}`
    } else {
      const date = dayjs(day).format('YYYY-MM-DD')
      Object.assign(form, { startDate: date, endDate: date, startTime: '09:00', endTime: '17:00' })
      form.isAllDay = true
      calendar.value = ''
    }
    previousStart = { date: form.startDate, time: form.startTime }
  },
  { immediate: true },
)

watch(
  () => [form.startDate, form.startTime] as const,
  ([date, time]) => {
    const previous = previousStart
    previousStart = { date, time }
    if (!previous.date || !date || (previous.date === date && previous.time === time)) return
    const end = endFollowingStart(form, previous)
    if (end) Object.assign(form, end)
  },
)

watch(
  () => [form.endDate, form.endTime],
  () => {
    const start = startBeforeEnd(form)
    if (start) Object.assign(form, start)
  },
)

watch(
  [calendar, () => store.calendars.data],
  ([picked, calendars]) => {
    const fallback = defaultCalendar(calendars)
    if (!picked && fallback) calendar.value = `${account.value}|${fallback.id}`
  },
  { immediate: true },
)

const calendarId = computed(() => calendar.value.split('|')[1] ?? '')

const PROBLEMS: Record<TimeOffProblem, string> = {
  'no-days': __('Pick the first and last day.'),
  'no-calendar': __('Pick a calendar.'),
  'ends-before-start': __('Time off must end after it starts.'),
}
const problem = computed(() => {
  const found = timeOffProblem(form, calendarId.value)
  return found ? PROBLEMS[found] : null
})

const create = useMutation(api.calendar.events.create)
const update = useMutation(api.calendar.events.update)

async function save({ close }: { close: () => void }) {
  if (problem.value) return
  const fields = timeOffInput(account.value, form, calendarId.value, event?.title || __('Time off'))
  if (event) {
    await update.run({
      ...fields,
      id: serverEventId(event) ?? event.id,
      uid: event.uid,
      organizer: event.organizer || undefined,
      description: event.description || undefined,
    })
    toast.success(__('Time off updated'))
  } else {
    await create.run(fields)
    toast.success(__('Time off added'))
  }
  emit('saved')
  close()
}
</script>
