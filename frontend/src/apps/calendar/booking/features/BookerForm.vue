<template>
  <form class="relative flex flex-col gap-4" novalidate @submit.prevent="submit">
    <div>
      <Button
        variant="ghost"
        icon-left="lucide-arrow-left"
        :label="step === 'code' ? __('Back to your details') : __('Back to times')"
        @click="back"
      />
    </div>

    <template v-if="step === 'details'">
      <h2 class="text-lg-semibold text-ink-gray-9">{{ __('Your details') }}</h2>
      <FormControl
        v-model="name"
        :label="__('Name')"
        variant="outline"
        autocomplete="name"
        :required="true"
        :maxlength="140"
      />
      <FormControl
        v-model="email"
        type="email"
        :label="__('Email')"
        variant="outline"
        autocomplete="email"
        :required="true"
      />
      <FormControl
        v-if="page.phone !== 'Off'"
        v-model="phone"
        type="tel"
        :label="page.phone === 'Required' ? __('Phone number') : __('Phone number (optional)')"
        variant="outline"
        autocomplete="tel"
        :required="page.phone === 'Required'"
        :maxlength="40"
      />
      <FormControl
        v-for="question in page.questions"
        :key="question.id"
        v-model="answers[question.id]"
        :type="question.kind === 'Long text' ? 'textarea' : 'text'"
        :label="question.required ? question.label : __('{0} (optional)', [question.label])"
        variant="outline"
        :rows="question.kind === 'Long text' ? 4 : undefined"
        :required="question.required"
        :maxlength="question.kind === 'Long text' ? 5000 : 500"
      />
      <div aria-hidden="true" class="absolute -left-full top-0 size-px overflow-hidden opacity-0">
        <label>
          {{ __('Website') }}
          <input v-model="website" name="website" type="text" tabindex="-1" autocomplete="off" />
        </label>
      </div>
    </template>

    <template v-else>
      <h2 class="text-lg-semibold text-ink-gray-9">{{ __('Check your email') }}</h2>
      <p class="text-p-base text-ink-gray-7">
        {{ __('We sent a 6-digit code to {0}. Type it here to book.', [email.trim()]) }}
      </p>
      <FormControl
        v-model="code"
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
      :label="step === 'details' && page.verify_email ? __('Continue') : __('Book')"
      :disabled="!ready"
      :loading="book.isPending || sendCode.isPending"
    />
  </form>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, reactive, ref, watch } from 'vue'

import { api, useMutation, type OutputOf } from '@/api'
import { failureLine } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type Page = OutputOf<typeof api.calendar.bookingPages.get>
export type Booked = OutputOf<typeof api.calendar.bookingPages.book>

const props = defineProps<{ page: Page; start: string; zone: string }>()
const emit = defineEmits<{ back: []; booked: [Booked, string]; taken: [] }>()

const step = ref<'details' | 'code'>('details')
const name = ref('')
const email = ref('')
const phone = ref('')
const answers = reactive<Record<string, string>>({})
const website = ref('')
const code = ref('')

const sendCode = useMutation(api.calendar.bookingPages.sendCode, { silent: true })
const book = useMutation(api.calendar.bookingPages.book, { silent: true })

const ready = computed(() => {
  if (step.value === 'code') return /^\d{6}$/.test(code.value.trim())
  return (
    !!name.value.trim() &&
    /^\S+@\S+\.\S+$/.test(email.value.trim()) &&
    (props.page.phone !== 'Required' || !!phone.value.trim()) &&
    props.page.questions.every((question) => !question.required || answers[question.id]?.trim())
  )
})

const problem = computed(() => {
  const error = book.error ?? sendCode.error
  if (!error) return undefined
  if (error instanceof TransportError && error.type === 'RateLimitExceededError')
    return __('Too many tries. Wait a little and try again.')
  return failureLine(error)
})

watch([name, email, phone, code], () => {
  book.reset()
  sendCode.reset()
})

function back() {
  if (step.value === 'code') step.value = 'details'
  else emit('back')
}

async function requestCode() {
  try {
    await sendCode.run({ slug: props.page.slug, email: email.value.trim() })
    step.value = 'code'
  } catch {
    return
  }
}

async function submit() {
  if (!ready.value) return
  if (step.value === 'details' && props.page.verify_email) {
    await requestCode()
    return
  }
  try {
    const made = await book.run({
      slug: props.page.slug,
      start: props.start,
      time_zone: props.zone,
      name: name.value.trim(),
      email: email.value.trim(),
      phone: props.page.phone === 'Off' ? null : phone.value.trim() || null,
      answers: Object.fromEntries(
        Object.entries(answers).filter(([, answer]) => answer?.trim()),
      ),
      code: step.value === 'code' ? code.value.trim() : null,
      website: website.value || null,
    })
    emit('booked', made, email.value.trim())
  } catch (error) {
    if (error instanceof TransportError && error.type === 'BookingSlotTaken') emit('taken')
  }
}
</script>
