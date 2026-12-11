<template>
  <div class="flex min-h-full flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <ConflictNote v-if="!problem" :conflicts="conflicts" :dated="range.first !== range.last" />
    </Teleport>
    <Teleport defer :to="titleTo ?? 'body'" :disabled="!titleTo || !active">
      <TitleField v-model="title" :label="__('Title')" :placeholder="__('Time off')" />
    </Teleport>
    <SectionCard
      v-if="calendarOptions.length"
      icon="lucide-sliders-horizontal"
      :title="__('Options')"
    >
      <dl class="flex flex-col px-3.5 py-1.5">
        <div class="flex h-9 items-center gap-3">
          <span class="lucide-calendar-days size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <dt class="flex-1 whitespace-nowrap text-base text-ink-gray-7">{{ __('Calendar') }}</dt>
          <dd class="-me-[9px] flex min-w-0 shrink items-center">
            <FormSelect
              v-model="calendar"
              variant="ghost"
              :options="calendarOptions"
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
      </dl>
    </SectionCard>
    <p v-if="problem" class="text-p-sm text-ink-red-6">{{ problem }}</p>
    <div
      v-if="!touch"
      class="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center"
    >
      <span class="flex size-10 items-center justify-center rounded-full bg-surface-gray-2">
        <CalendarOff class="size-5 text-ink-gray-5" :stroke-width="1.5" />
      </span>
      <p class="max-w-64 text-p-sm text-ink-gray-5">{{ EXPLAINER }}</p>
    </div>
    <Teleport defer :to="footerTo ?? 'body'" :disabled="!footerTo || !active">
      <Button
        v-if="touch"
        variant="solid"
        size="md"
        :label="__('Save')"
        :disabled="!!problem || unchanged"
        :loading="saving"
        class="w-full"
        @click="save"
      />
      <div v-else class="ml-auto flex gap-2">
        <Button
          variant="solid"
          :label="__('Save')"
          :disabled="!!problem || unchanged"
          :loading="saving"
          class="min-w-16"
          @click="save"
        />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { Button, toast } from 'frappe-ui'
import { CalendarOff } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import type { When } from '@/apps/calendar/components/DatesFirst/kinds'
import SectionCard from '@/apps/calendar/components/DatesFirst/SectionCard.vue'
import TitleField from '@/apps/calendar/components/DatesFirst/TitleField.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { userStore } from '@/apps/calendar/stores/user'
import { formSpan } from '@/apps/calendar/utils/availability'
import { defaultCalendar, destinationOptions } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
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

const calendar = ref(
  editing ? `${editing.account}|${editing.calendars?.[0]?.calendar_id ?? ''}` : '',
)
const calendarOptions = computed(() =>
  destinationOptions(store.calendarOptions, calendar.value).filter(
    (option) => option.account === account.value,
  ),
)
watch(
  () => store.calendars.data,
  (calendars) => {
    const fallback = defaultCalendar(calendars)
    if (!calendar.value && fallback) calendar.value = `${account.value}|${fallback.id}`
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
  const found = timeOffProblem(timeOff.value, calendarId.value)
  return found ? PROBLEMS[found] : null
})

const { conflicts } = useAvailability({
  span: () => formSpan(timeOff.value),
  account: () => account.value,
  uid: () => editing?.uid,
  calendars: () => store.calendars.data,
  ownEmails: () =>
    [...(store.identities.data ?? []), ...(store.participantIdentities.data ?? [])].map(
      (identity) => identity.email,
    ),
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
