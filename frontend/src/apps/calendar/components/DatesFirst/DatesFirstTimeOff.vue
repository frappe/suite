<template>
  <div class="flex min-h-full flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <ConflictNote v-if="!problem" :conflicts="conflicts" :dated="range.first !== range.last" />
    </Teleport>
    <Teleport defer :to="titleTo ?? 'body'" :disabled="!titleTo || !active">
      <TitleField
        v-model="title"
        :label="__('Title')"
        :placeholder="__('Time off')"
        :autofocus="active && !touch"
      />
    </Teleport>
    <SectionCard
      v-if="calendarOptions.length"
      icon="lucide-sliders-horizontal"
      :title="__('Options')"
    >
      <dl class="flex flex-col px-3.5 py-1.5">
        <CalendarRow v-model="calendar" :options="calendarOptions" />
      </dl>
    </SectionCard>
    <p v-if="problem" class="text-p-sm text-ink-red-6">{{ problem }}</p>
    <div
      v-if="!touch"
      class="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center"
    >
      <span class="flex size-10 items-center justify-center rounded-full bg-surface-gray-2">
        <span class="lucide-calendar-off size-5 text-ink-gray-5" aria-hidden="true" />
      </span>
      <p class="max-w-64 text-p-sm text-ink-gray-5">{{ EXPLAINER }}</p>
    </div>
    <FormFooter
      :to="footerTo"
      :active
      :touch
      :label="__('Save')"
      :disabled="!!problem || unchanged"
      :loading="saving"
      @submit="save"
    />
  </div>
</template>

<script setup lang="ts">
import { toast } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import CalendarRow from '@/apps/calendar/components/DatesFirst/CalendarRow.vue'
import { useFormCalendar } from '@/apps/calendar/components/DatesFirst/formCalendar'
import FormFooter from '@/apps/calendar/components/DatesFirst/FormFooter.vue'
import type { When } from '@/apps/calendar/components/DatesFirst/kinds'
import TitleField from '@/apps/calendar/components/DatesFirst/TitleField.vue'
import SectionCard from '@/apps/calendar/components/SectionCard.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { userStore } from '@/apps/calendar/stores/user'
import { formSpan } from '@/apps/calendar/utils/availability'
import type { DayRange } from '@/apps/calendar/utils/dayRange'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import {
  timeOffInput,
  timeOffProblem,
  type TimeOffForm,
  type TimeOffOccurrence,
  type TimeOffProblem,
} from '@/apps/calendar/utils/timeOff'
import { translate as __ } from '@/platform/translation'

const pages = useQuery(api.calendar.bookingPages.list, {})
const EXPLAINER = computed(() =>
  pages.data?.some((page) => page.enabled)
    ? __(
        "People who invite you see you aren't free, and your booking pages skip this time. Nobody is sent anything.",
      )
    : __("People who invite you see you aren't free. Nobody is sent anything."),
)

const {
  range,
  when,
  touch = false,
  footerTo = null,
  asideTo = null,
  titleTo = null,
  active = true,
  editing = null,
} = defineProps<{
  range: DayRange
  when: When
  touch?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  titleTo?: HTMLElement | null
  active?: boolean
  editing?: EditedTimeOff | null
}>()
const emit = defineEmits<{ saved: [] }>()

interface EditedTimeOff extends TimeOffOccurrence {
  id: string
  uid: string
  account: string
  title?: string | null
  privacy?: string | null
  organizer?: string | null
  description?: string | null
  event_id?: string
  master_id?: string
  calendars?: { calendar_id: string }[]
}

const store = userStore()
const account = computed(() => editing?.account ?? store.accountId)
const title = ref(editing?.title && editing.title !== __('Time off') ? editing.title : '')
const timeOff = computed<TimeOffForm>(() => ({
  ...when,
  title: title.value.trim() || __('Time off'),
  startDate: range.first,
  endDate: range.last,
  privacy: editing?.privacy || 'Public',
}))

const {
  calendar,
  options: calendarOptions,
  calendarId,
} = useFormCalendar(
  () => account.value,
  editing ? `${editing.account}|${editing.calendars?.[0]?.calendar_id ?? ''}` : '',
)

const PROBLEMS: Record<TimeOffProblem, string> = {
  'no-days': __('Pick the first and last day.'),
  'no-calendar': __('Pick a calendar.'),
  'ends-before-start': __('Time off must end after it starts.'),
}
const problem = computed(() => {
  const found = timeOffProblem(timeOff.value, calendarId.value)
  return found ? PROBLEMS[found] : null
})

const { conflicts } = useAvailability({
  span: () => formSpan(timeOff.value),
  account: () => account.value,
  uid: () => editing?.uid,
})

const asSaved = () => JSON.stringify([timeOff.value, calendar.value])
const openedAs = editing ? asSaved() : null
const unchanged = computed(() => openedAs !== null && asSaved() === openedAs)

const create = useMutation(api.calendar.events.create)
const update = useMutation(api.calendar.events.update)
const saving = computed(() => create.isPending || update.isPending)

async function save() {
  if (problem.value || unchanged.value) return
  const fields = timeOffInput(
    account.value,
    timeOff.value,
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
}
</script>
