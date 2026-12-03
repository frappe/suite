<template>
  <aside
    class="rounded-7 border-outline-gray-1 bg-surface-base flex flex-col gap-4 border p-5 shadow-sm"
    :aria-label="__('What people see')"
  >
    <div v-if="host" class="flex min-w-0 items-center gap-2">
      <Avatar size="md" :image="host.avatar ?? undefined" :label="host.fullName" />
      <span class="text-ink-gray-6 truncate text-sm">{{ host.fullName }}</span>
    </div>
    <div class="flex flex-col gap-1.5">
      <p
        class="text-lg-semibold truncate"
        :class="draft.title.trim() ? 'text-ink-gray-9' : 'text-ink-gray-4'"
      >
        {{ draft.title.trim() || __('Intro call') }}
      </p>
      <p v-if="draft.description.trim()" class="text-p-sm text-ink-gray-6 line-clamp-3">
        {{ draft.description }}
      </p>
      <div class="text-ink-gray-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span class="flex items-center gap-1.5">
          <span class="lucide-clock size-3.5" aria-hidden="true" />
          {{ minutesLabel(draft.length) }}
        </span>
        <span class="flex min-w-0 items-center gap-1.5">
          <span class="lucide-globe size-3.5 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ draft.time_zone }}</span>
        </span>
      </div>
    </div>

    <div v-if="showing === 'form'" class="flex flex-col gap-3">
      <p class="text-ink-gray-9 text-base font-medium">{{ __('Your details') }}</p>
      <FormControl :label="__('Name')" variant="outline" :required="true" disabled />
      <FormControl :label="__('Email')" variant="outline" :required="true" disabled />
      <FormControl
        v-for="(question, index) in askedQuestions"
        :key="question.id ?? `new-${index}`"
        :type="ANSWER_TYPE[question.kind]"
        :label="question.required ? question.label : __('{0} (optional)', [question.label])"
        variant="outline"
        :rows="question.kind === 'Long text' ? 3 : undefined"
        :required="question.required"
        disabled
      />
      <p v-if="draft.verify_email" class="text-p-sm text-ink-gray-5">
        {{ __('Then they type the 6-digit code we email them.') }}
      </p>
    </div>

    <div v-else class="flex flex-col gap-3">
      <div class="rounded-5 bg-surface-gray-2 grid grid-cols-7 gap-0.5 p-0.5">
        <button
          v-for="(day, index) in days"
          :key="index"
          type="button"
          class="rounded-4 flex flex-col items-center gap-1 py-1.5 text-sm transition-colors"
          :class="
            index === shownIndex
              ? 'bg-surface-elevation-3 text-ink-gray-9 shadow-base'
              : day.slots.length
                ? 'text-ink-gray-8 hover:bg-surface-gray-3'
                : 'text-ink-gray-4'
          "
          :disabled="!day.slots.length"
          :aria-pressed="index === shownIndex"
          :aria-label="day.date.format('dddd, D MMMM')"
          @click="picked = index"
        >
          <span :class="day.slots.length ? 'text-ink-gray-5' : ''">
            {{ index === 0 ? __('Today') : day.date.format('dd') }}
          </span>
          <span class="font-medium">{{ day.date.format('D') }}</span>
        </button>
      </div>

      <template v-if="shown">
        <ul class="grid grid-cols-3 gap-1.5">
          <li
            v-for="slot in shown.slots.slice(0, SLOTS_SHOWN)"
            :key="slot.minutes"
            class="rounded-4 border px-1 py-1.5 text-center text-sm"
            :class="{
              'border-outline-gray-2 text-ink-gray-8': slot.state === 'free',
              'bg-surface-gray-3 text-ink-gray-5 border-transparent line-through':
                slot.state === 'taken',
              'border-outline-gray-2 text-ink-gray-4 border-dashed': slot.state === 'blocked',
            }"
          >
            {{ shown.date.add(slot.minutes, 'minute').format('h:mm A') }}
          </li>
        </ul>
        <p v-if="shown.slots.length > SLOTS_SHOWN" class="text-p-sm text-ink-gray-5">
          {{ __('and {0} more', [shown.slots.length - SLOTS_SHOWN]) }}
        </p>
      </template>
      <p v-else class="text-p-sm text-ink-gray-5">
        {{ __('Nobody can book in the next {0} days with these settings.', [days.length]) }}
      </p>

      <div v-if="notes.length" class="flex flex-col gap-1">
        <p v-for="note in notes" :key="note" class="text-p-sm text-ink-gray-5">{{ note }}</p>
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { Avatar, FormControl } from 'frappe-ui'
import { computed, ref } from 'vue'

import { minutesLabel, type BookingPageDraft } from '@/apps/calendar/utils/bookingPage'
import { previewDays } from '@/apps/calendar/utils/bookingPreview'
import dayjs from '@/apps/calendar/utils/dayjs'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

const { draft, showing = 'page' } = defineProps<{
  draft: BookingPageDraft
  showing?: 'page' | 'form'
}>()

const ANSWER_TYPE = {
  'Short text': 'text',
  'Long text': 'textarea',
  Phone: 'tel',
} as const satisfies Record<BookingPageDraft['questions'][number]['kind'], string>

const host = useSession().user

const askedQuestions = computed(() => draft.questions.filter((question) => question.label.trim()))

const SLOTS_SHOWN = 18
const ROOMY_DAY = 3
const picked = ref<number | null>(null)

function nowIn(zone: string) {
  try {
    return dayjs(dayjs().tz(zone).format('YYYY-MM-DDTHH:mm:ss'))
  } catch {
    return dayjs()
  }
}

const days = computed(() => previewDays(draft, nowIn(draft.time_zone)))
const shownIndex = computed(() => {
  if (picked.value !== null && days.value[picked.value]?.slots.length) return picked.value
  const roomy = days.value.findIndex((day) => day.slots.length >= ROOMY_DAY)
  return roomy >= 0 ? roomy : days.value.findIndex((day) => day.slots.length)
})
const shown = computed(() => days.value[shownIndex.value])

const notes = computed(() => {
  const lines: string[] = []
  const notice = minutesLabel(draft.minimum_notice)
  const today = days.value[0]
  const day = shown.value
  if (today && !today.slots.length && today.hidden)
    lines.push(__('No times today: the rest of the day falls within the {0} notice.', [notice]))
  if (day?.hidden === 1)
    lines.push(__('1 earlier time is hidden: it falls within the {0} notice.', [notice]))
  else if (day && day.hidden > 1)
    lines.push(
      __('{0} earlier times are hidden: they fall within the {1} notice.', [day.hidden, notice]),
    )
  if (day?.slots.some((slot) => slot.state === 'blocked'))
    lines.push(
      __('Crossed out: a sample booking. Dashed: too close to it, with the {0} buffer.', [
        minutesLabel(draft.buffer),
      ]),
    )
  else if (day?.slots.some((slot) => slot.state === 'taken'))
    lines.push(__('Crossed out: a sample booking.'))
  return lines
})
</script>
