<template>
  <form class="relative flex flex-col gap-4" novalidate @submit.prevent="submit">
    <div>
      <Button
        variant="ghost"
        icon-left="lucide-arrow-left"
        :label="draft.step === 'code' ? __('Back to your details') : __('Back to times')"
        @click="back"
      />
    </div>

    <template v-if="draft.step === 'details'">
      <h2 class="text-lg-semibold text-ink-gray-9">{{ __('Your details') }}</h2>
      <FormControl
        v-model="draft.name"
        :label="__('Name')"
        variant="outline"
        autocomplete="name"
        :required="true"
        :maxlength="140"
      />
      <FormControl
        v-model="draft.email"
        type="email"
        :label="__('Email')"
        variant="outline"
        autocomplete="email"
        :required="true"
      />
      <FormControl
        v-for="question in page.questions"
        :key="question.id"
        v-model="draft.answers[question.id]"
        :type="ANSWER_TYPE[question.kind]"
        :label="question.label"
        variant="outline"
        :rows="question.kind === 'Long text' ? 4 : undefined"
        :autocomplete="question.kind === 'Phone' ? 'tel' : undefined"
        :required="question.required"
        :maxlength="MAX_ANSWER[question.kind]"
      />
      <div aria-hidden="true" class="absolute -left-full top-0 size-px overflow-hidden opacity-0">
        <label>
          {{ __('Leave this empty') }}
          <input
            v-model="slotHint"
            name="slot_hint"
            type="text"
            tabindex="-1"
            autocomplete="off"
            data-1p-ignore
            data-lpignore="true"
            data-form-type="other"
          />
        </label>
      </div>
    </template>

    <template v-else>
      <h2 class="text-lg-semibold text-ink-gray-9">{{ __('Check your email') }}</h2>
      <p class="text-p-base text-ink-gray-7">
        {{ __('We sent a 6-digit code to {0}. Type it here to book.', [draft.email.trim()]) }}
      </p>
      <FormControl
        v-model="draft.code"
        :label="__('Code')"
        variant="outline"
        inputmode="numeric"
        autocomplete="one-time-code"
        :maxlength="6"
      />
      <Button
        class="self-start"
        variant="ghost"
        :label="__('Send a new code')"
        :loading="sendCode.isPending"
        @click="requestCode"
      />
    </template>

    <ErrorMessage :message="problem" />
    <Button
      type="submit"
      size="md"
      variant="solid"
      :label="draft.step === 'details' && page.verify_email ? __('Continue') : __('Book')"
      :disabled="!ready"
      :loading="book.isPending || sendCode.isPending"
    />
  </form>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useMutation, type OutputOf } from '@/api'
import { failureLine } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type Page = OutputOf<typeof api.calendar.bookingPages.get>
export type Booked = OutputOf<typeof api.calendar.bookingPages.book>
type Kind = Page['questions'][number]['kind']

const ANSWER_TYPE = {
  'Short text': 'text',
  'Long text': 'textarea',
  Phone: 'tel',
} as const satisfies Record<Kind, string>
const MAX_ANSWER: Record<Kind, number> = { 'Short text': 500, 'Long text': 5000, Phone: 40 }

export interface BookerDraft {
  step: 'details' | 'code'
  name: string
  email: string
  answers: Record<string, string>
  code: string
}

const props = defineProps<{ page: Page; start: string; zone: string }>()
const draft = defineModel<BookerDraft>('draft', { required: true })
const emit = defineEmits<{ back: []; booked: [Booked, string]; taken: [] }>()

const slotHint = ref('')

const sendCode = useMutation(api.calendar.bookingPages.sendCode, { silent: true })
const book = useMutation(api.calendar.bookingPages.book, { silent: true })

const ready = computed(() => {
  if (draft.value.step === 'code') return /^\d{6}$/.test(draft.value.code.trim())
  return (
    !!draft.value.name.trim() &&
    /^\S+@\S+\.\S+$/.test(draft.value.email.trim()) &&
    props.page.questions.every(
      (question) => !question.required || draft.value.answers[question.id]?.trim(),
    )
  )
})

const problem = computed(() => {
  const error = book.error ?? sendCode.error
  if (!error) return undefined
  if (error instanceof TransportError && error.type === 'RateLimitExceededError')
    return __('Too many tries. Wait a little and try again.')
  return failureLine(error)
})

watch([() => draft.value.name, () => draft.value.email, () => draft.value.code], () => {
  book.reset()
  sendCode.reset()
})

function back() {
  if (draft.value.step === 'code') draft.value.step = 'details'
  else emit('back')
}

async function requestCode() {
  try {
    await sendCode.run({ slug: props.page.slug, email: draft.value.email.trim() })
    draft.value.step = 'code'
  } catch {
    return
  }
}

async function submit() {
  if (!ready.value) return
  if (draft.value.step === 'details' && props.page.verify_email) {
    await requestCode()
    return
  }
  try {
    const made = await book.run({
      slug: props.page.slug,
      start: props.start,
      time_zone: props.zone,
      name: draft.value.name.trim(),
      email: draft.value.email.trim(),
      answers: Object.fromEntries(
        Object.entries(draft.value.answers).filter(([, answer]) => answer?.trim()),
      ),
      code: draft.value.step === 'code' ? draft.value.code.trim() : null,
      slot_hint: slotHint.value || null,
    })
    emit('booked', made, draft.value.email.trim())
  } catch (error) {
    if (error instanceof TransportError && error.type === 'BookingSlotTaken') emit('taken')
  }
}
</script>
