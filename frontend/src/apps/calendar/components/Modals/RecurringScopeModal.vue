<script setup lang="ts">
import { Button, Dialog, Radio, RadioGroup } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import type { RecurringScope, RecurringScopeOption } from '@/apps/calendar/utils/recurringScope'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useScreenSize } from '@/platform/phone-width'

/**
 * The question a recurring event asks before it is changed: which of its
 * occurrences did you mean?
 *
 * It used to be asked with a button per answer, which put the far-reaching
 * choice — the whole series — in the primary style and left no room for the
 * third answer. Here the answers are a list, the safe one is pre-selected so
 * Enter does the least far-reaching thing, and the single primary button
 * carries the verb of whatever asked: Update, Delete, Send.
 *
 * A phone asks it as an action sheet instead: an answer per row, under the thumb, a tap on one
 * doing it, and Cancel last.
 */
const show = defineModel<boolean>()

const {
  title,
  icon = 'lucide-repeat',
  options,
  confirmLabel,
  theme = 'gray',
  loading = false,
} = defineProps<{
  title: string
  /** A `lucide-*` name, and the tone its badge is drawn in. */
  icon?: string
  iconTheme?: 'amber' | 'blue' | 'red' | 'green'
  /** Safest first: the first one that can be picked is the one pre-selected. */
  options: RecurringScopeOption[]
  confirmLabel: string
  theme?: 'gray' | 'red'
  loading?: boolean
}>()

const emit = defineEmits<{ confirm: [scope: RecurringScope] }>()

const scope = ref<RecurringScope>()

// Picked afresh every time it opens. An answer left standing from the last
// time would quietly decide this one — and the two are rarely the same event.
watch(
  () => show.value,
  (open) => {
    if (open) scope.value = options.find((option) => !option.disabled)?.value
  },
  { immediate: true },
)

const confirm = () => {
  if (scope.value) emit('confirm', scope.value)
}

const { isMobile } = useScreenSize()
const sheetActions = computed(() =>
  options.map((option) => ({
    label: option.label,
    disabled: option.disabled,
    theme,
    loading: loading && scope.value === option.value,
    onClick: () => {
      scope.value = option.value
      confirm()
    },
  })),
)
</script>

<template>
  <AdaptiveDialog v-if="isMobile" v-model:open="show" :title :actions="sheetActions" />
  <Dialog v-else v-model:open="show" size="sm" :title="title" :icon="icon" :theme="iconTheme">
    <template #default>
      <RadioGroup v-model="scope" padded>
        <Radio
          v-for="option in options"
          :key="option.value"
          :value="option.value"
          :label="option.label"
          :disabled="option.disabled"
        />
      </RadioGroup>
    </template>
    <template #actions>
      <!-- Cancel sits away from the verb: the two are opposite answers, and side by
			     side the destructive one is a slip away from the safe one. -->
      <div class="flex items-center justify-between">
        <Button :label="__('Cancel')" variant="ghost" @click="show = false" />
        <Button
          :label="confirmLabel"
          variant="solid"
          :theme="theme"
          :loading="loading"
          :disabled="!scope"
          @click="confirm"
        />
      </div>
    </template>
  </Dialog>
</template>
