<template>
  <fieldset class="rounded-7 border-outline-gray-2 border">
    <legend class="sr-only">{{ __('Booking form') }}</legend>
    <div class="flex h-10 items-center gap-3 border-b px-3.5" aria-hidden="true">
      <span class="lucide-clipboard-list text-ink-gray-5 size-4 shrink-0" />
      <span class="leading-tighter flex-1 text-base font-medium">{{ __('Booking form') }}</span>
    </div>
    <ul class="flex flex-col px-2 py-1.5">
      <li v-for="fixed in FIXED" :key="fixed.label" class="flex h-9 items-center gap-2">
        <span class="flex size-7 shrink-0 items-center justify-center" aria-hidden="true">
          <span :class="[fixed.icon, 'text-ink-gray-5 size-4']" />
        </span>
        <span class="text-ink-gray-8 leading-tighter min-w-0 flex-1 px-2 text-base">
          {{ fixed.label }}
        </span>
        <Checkbox
          :model-value="true"
          :label="__('Required')"
          :disabled="true"
          class="ms-1.5 shrink-0"
        />
        <span class="size-7 shrink-0" aria-hidden="true" />
      </li>
      <li
        v-for="(question, index) in questions"
        :key="question.id ?? `new-${index}`"
        class="flex h-9 items-center gap-2"
      >
        <AdaptiveDropdown :options="kindOptions(question)" :title="__('Answer type')">
          <Button
            variant="ghost"
            :icon="KIND_ICONS[question.kind]"
            :tooltip="kindLabel(question.kind)"
            :aria-label="__('Answer type for item {0}: {1}', [index + 1, kindLabel(question.kind)])"
          />
        </AdaptiveDropdown>
        <TextInput
          v-model="question.label"
          class="min-w-0 flex-1"
          variant="subtle"
          :placeholder="__('What to ask')"
          :aria-label="__('Item {0}', [index + 1])"
          :maxlength="140"
        />
        <Checkbox
          :model-value="question.required"
          :label="__('Required')"
          class="ms-1.5 shrink-0"
          @update:model-value="(required) => (question.required = !!required)"
        />
        <Button
          variant="ghost"
          icon="lucide-x"
          :aria-label="__('Remove item {0}', [index + 1])"
          @click="questions.splice(index, 1)"
        />
      </li>
    </ul>
    <div v-if="questions.length < MAX_QUESTIONS" class="px-1.5 pb-2">
      <AdaptiveDropdown :options="addOptions" :title="__('Add item')">
        <Button variant="ghost" icon-left="lucide-plus" :label="__('Add item')" />
      </AdaptiveDropdown>
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import { Button, Checkbox, TextInput } from 'frappe-ui'
import { computed } from 'vue'

import type { QuestionDraft, QuestionKind } from '@/apps/calendar/utils/bookingPage'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const MAX_QUESTIONS = 10

const questions = defineModel<QuestionDraft[]>('questions', { required: true })

const FIXED = [
  { label: __('Name'), icon: 'lucide-user-round' },
  { label: __('Email'), icon: 'lucide-mail' },
]

const KIND_ICONS: Record<QuestionKind, string> = {
  'Short text': 'lucide-text-cursor-input',
  'Long text': 'lucide-text',
  Phone: 'lucide-phone',
}
const KINDS: { kind: QuestionKind; label: string }[] = [
  { kind: 'Short text', label: __('Short answer') },
  { kind: 'Long text', label: __('Long answer') },
  { kind: 'Phone', label: __('Phone number') },
]
const kindLabel = (kind: QuestionKind) => KINDS.find((entry) => entry.kind === kind)?.label ?? kind

const askingPhone = computed(() => questions.value.some((question) => question.kind === 'Phone'))

function kindOptions(question: QuestionDraft) {
  return KINDS.map((entry) => ({
    label: entry.label,
    icon: KIND_ICONS[entry.kind],
    selected: question.kind === entry.kind,
    condition: () => entry.kind !== 'Phone' || question.kind === 'Phone' || !askingPhone.value,
    onClick: () => {
      if (entry.kind === 'Phone' && !question.label.trim()) question.label = __('Phone number')
      question.kind = entry.kind
    },
  }))
}

const addOptions = computed(() =>
  KINDS.map((entry) => ({
    label: entry.label,
    icon: KIND_ICONS[entry.kind],
    condition: () => entry.kind !== 'Phone' || !askingPhone.value,
    onClick: () => add(entry.kind),
  })),
)

function add(kind: QuestionKind) {
  questions.value.push({
    label: kind === 'Phone' ? __('Phone number') : '',
    kind,
    required: false,
  })
}
</script>
