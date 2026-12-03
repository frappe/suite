<template>
  <fieldset class="flex flex-col gap-3">
    <legend class="sr-only">{{ __('Questions') }}</legend>
    <div
      v-for="(question, index) in questions"
      :key="question.id ?? `new-${index}`"
      class="flex flex-col gap-2 rounded-4 border border-outline-gray-1 p-3"
    >
      <div class="flex items-start gap-2">
        <TextInput
          v-model="question.label"
          class="flex-1"
          variant="outline"
          :placeholder="__('Question')"
          :aria-label="__('Question {0}', [index + 1])"
          :maxlength="140"
        />
        <Button
          variant="ghost"
          icon="lucide-x"
          :aria-label="__('Remove question {0}', [index + 1])"
          @click="questions.splice(index, 1)"
        />
      </div>
      <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Select
          v-model="question.kind"
          class="w-40"
          variant="outline"
          :options="kindChoices"
          :aria-label="__('Answer for question {0}', [index + 1])"
        />
        <Checkbox v-model="question.required" :label="__('Required')" />
      </div>
    </div>
    <Button
      v-if="questions.length < MAX_QUESTIONS"
      class="self-start"
      icon-left="lucide-plus"
      :label="__('Add question')"
      @click="addQuestion"
    />
  </fieldset>
</template>

<script setup lang="ts">
import { Button, Checkbox, Select, TextInput } from 'frappe-ui'

import type { QuestionDraft } from '@/apps/calendar/utils/bookingPage'
import { translate as __ } from '@/platform/translation'

const MAX_QUESTIONS = 10

const questions = defineModel<QuestionDraft[]>('questions', { required: true })

const kindChoices = [
  { label: __('Short answer'), value: 'Short text' },
  { label: __('Long answer'), value: 'Long text' },
  { label: __('Phone number'), value: 'Phone' },
]

function addQuestion() {
  const askingPhone = questions.value.some((question) => question.kind === 'Phone')
  questions.value.push(
    askingPhone
      ? { label: '', kind: 'Short text', required: false }
      : { label: __('Phone number'), kind: 'Phone', required: false },
  )
}
</script>
