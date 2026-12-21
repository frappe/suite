<template>
  <div class="relative">
    <Textarea
      ref="field"
      v-model="reason"
      variant="ghost"
      :aria-label="__('Reason')"
      :aria-required="required || undefined"
      :placeholder="marked ? undefined : (placeholder ?? ADD_REASON)"
      :rows="compact ? 1 : 3"
      :class="compact && 'max-h-28 resize-none !py-2 !text-p-base [field-sizing:content]'"
    />
    <span
      v-if="marked && !reason"
      class="pointer-events-none absolute inset-x-0 top-0 px-2 text-ink-gray-4"
      :class="compact ? 'py-2 text-p-base' : 'py-1.5 text-p-sm'"
      aria-hidden="true"
    >
      {{ placeholder ?? ADD_REASON }}<span class="text-ink-red-4"> *</span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { Textarea } from 'frappe-ui'
import { computed, onMounted, useTemplateRef, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

const {
  required = false,
  markRequired = false,
  compact = false,
  autofocus = false,
  placeholder,
} = defineProps<{
  required?: boolean
  markRequired?: boolean
  compact?: boolean
  autofocus?: boolean
  placeholder?: string
}>()
const reason = defineModel<string>({ required: true })

const ADD_REASON = __('Add a reason')
const marked = computed(() => required && markRequired)

const field = useTemplateRef<{ focus: () => void }>('field')
function focusIfEmpty() {
  if (!reason.value) field.value?.focus()
}
onMounted(() => {
  if (autofocus) focusIfEmpty()
})
watch(
  () => autofocus,
  (focus) => {
    if (focus) focusIfEmpty()
  },
  { flush: 'post' },
)
</script>
