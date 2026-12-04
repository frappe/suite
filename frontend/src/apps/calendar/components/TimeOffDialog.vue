<template>
  <component
    :is="isMobile ? BottomSheet : Dialog"
    v-bind="isMobile ? { title: heading } : { size: 'xl', bare: true }"
    v-model:open="open"
  >
    <template #default>
      <div class="flex flex-col text-ink-gray-8">
        <div v-if="!isMobile" class="flex items-center border-b px-6 py-4">
          <DialogTitle class="text-md font-semibold">{{ heading }}</DialogTitle>
          <DialogDescription class="sr-only">
            {{ __('Mark time you are away.') }}
          </DialogDescription>
          <Button variant="ghost" class="ml-auto" :aria-label="__('Close')" @click="open = false">
            <template #icon><X :size="18" class="icon text-ink-gray-5" /></template>
          </Button>
        </div>
        <div
          class="flex flex-col gap-4"
          :class="isMobile ? 'px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]' : 'px-6 py-5'"
        >
          <EventTitleField ref="titleField" v-model="form.title" :placeholder="__('Time off')" />
          <EventTimeCard
            v-model:start-date="form.startDate"
            v-model:start-time="form.startTime"
            v-model:end-date="form.endDate"
            v-model:end-time="form.endTime"
            v-model:is-all-day="form.isAllDay"
            :repeating="repeats"
            :repeat-label="repeatLabel"
            @toggle-repeat="showRepeat = true"
          />
          <div v-if="calendarOptions.length > 1" class="flex gap-3">
            <CalendarDays :size="16" class="icon mt-7 shrink-0 text-ink-gray-5" />
            <FormControl
              v-model="calendar"
              type="select"
              :label="__('Calendar')"
              :options="calendarOptions"
              class="min-w-0 flex-1"
            >
              <template #item-prefix="{ item }">
                <span
                  class="size-2.5 shrink-0 rounded-full"
                  :style="{ background: eventColor(item.color) }"
                />
              </template>
            </FormControl>
          </div>
          <p class="text-p-sm" :class="problem ? 'text-ink-red-4' : 'text-ink-gray-5'">
            {{ problem ?? __('You show as busy, so nobody can book you then.') }}
          </p>
          <Button
            v-if="isMobile"
            variant="solid"
            size="md"
            :label="__('Save')"
            :disabled="!!problem || unchanged"
            :loading="saving"
            @click="save"
          />
        </div>
        <div v-if="!isMobile" class="flex justify-end gap-2 border-t px-6 py-3.5">
          <Button :label="__('Cancel')" variant="outline" @click="open = false" />
          <Button
            :label="__('Save')"
            variant="solid"
            :disabled="!!problem || unchanged"
            :loading="saving"
            @click="save"
          />
        </div>
      </div>
    </template>
  </component>
  <EventRepeatSettingsModal
    v-if="open"
    v-model="showRepeat"
    :start-date="form.startDate"
    :r-rule="form.recurrence_rule"
    @update-recurrence-rule="setRepeat"
  />
</template>

<script setup lang="ts">
import { BottomSheet, Button, Dialog, FormControl, toast } from 'frappe-ui'
import { CalendarDays, X } from 'lucide-vue-next'
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue'

import { api, useMutation } from '@/api'
import EventTimeCard from '@/apps/calendar/components/EventTimeCard.vue'
import EventTitleField from '@/apps/calendar/components/EventTitleField.vue'
import EventRepeatSettingsModal from '@/apps/calendar/components/Modals/EventRepeatSettingsModal.vue'
import { userStore } from '@/apps/calendar/stores/user'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import dayjs from '@/apps/calendar/utils/dayjs'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import { endFollowingStart, startBeforeEnd } from '@/apps/calendar/utils/eventWrite'
import { getRepeatMessage } from '@/apps/calendar/utils/format'
import {
  timeOffFormOf,
  timeOffInput,
  timeOffProblem,
  timeOffSeriesOf,
  type TimeOffForm,
  type TimeOffOccurrence,
  type TimeOffProblem,
} from '@/apps/calendar/utils/timeOff'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const open = defineModel<boolean>('open', { required: true })
interface TimeOffRow extends TimeOffOccurrence {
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

const { day, event: row = null } = defineProps<{ day: Date; event?: TimeOffRow | null }>()
const event = computed(() => row && timeOffSeriesOf(row))
const emit = defineEmits<{ saved: [] }>()

const store = userStore()
const { isMobile } = useScreenSize()
const titleField = useTemplateRef<InstanceType<typeof EventTitleField>>('titleField')
const heading = computed(() => (event.value ? __('Edit time off') : __('New time off')))

const BLANK = { title: __('Time off'), recurrence_rule: {}, privacy: 'Public' }

const form = reactive<TimeOffForm>({
  ...BLANK,
  startDate: '',
  startTime: '09:00',
  endDate: '',
  endTime: '17:00',
  isAllDay: true,
})
const calendar = ref('')
let previousStart = { date: '', time: '' }
const asOpened = () => JSON.stringify([form, calendar.value])
const openedAs = ref<string | null>(null)
const unchanged = computed(() => openedAs.value !== null && asOpened() === openedAs.value)

const account = computed<string>(() => event.value?.account ?? store.accountId)

const calendarOptions = computed(() =>
  destinationOptions(store.calendarOptions, calendar.value).filter(
    (option) => option.account === account.value,
  ),
)

watch(
  open,
  (opened) => {
    if (!opened) return
    const editing = event.value
    if (editing) {
      Object.assign(form, timeOffFormOf(editing))
      calendar.value = `${editing.account}|${editing.calendars?.[0]?.calendar_id ?? ''}`
    } else {
      const date = dayjs(day).format('YYYY-MM-DD')
      Object.assign(form, {
        ...BLANK,
        startDate: date,
        endDate: date,
        startTime: '09:00',
        endTime: '17:00',
      })
      form.isAllDay = true
      calendar.value = ''
    }
    previousStart = { date: form.startDate, time: form.startTime }
    openedAs.value = editing ? asOpened() : null
    void nextTick(() => titleField.value?.focusAndSelect())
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

const showRepeat = ref(false)
const repeats = computed(() => !!form.recurrence_rule.frequency)
const repeatLabel = computed(() => {
  if (!form.recurrence_rule.frequency) return __('Repeat')
  const message = getRepeatMessage(form.recurrence_rule)
  return __('Repeats {0}', [message.charAt(0).toLowerCase() + message.slice(1)])
})
const setRepeat = (rule: TimeOffForm['recurrence_rule']) => {
  form.recurrence_rule = rule
}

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

const saving = computed(() => create.isPending || update.isPending)

async function save() {
  if (problem.value || unchanged.value) return
  const editing = event.value
  const fields = timeOffInput(
    account.value,
    form,
    calendarId.value,
    __('Time off'),
    editing ?? undefined,
  )
  if (editing) {
    await update.run({
      ...fields,
      id: serverEventId(editing) ?? editing.id,
      uid: editing.uid,
      organizer: editing.organizer || undefined,
      description: editing.description || undefined,
    })
    toast.success(__('Time off updated'))
  } else {
    await create.run(fields)
    toast.success(__('Time off added'))
  }
  emit('saved')
  open.value = false
}
</script>
