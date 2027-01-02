<script setup lang="ts">
import { Button, Dialog, Radio, RadioGroup } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import type { RecurringScope, RecurringScopeOption } from '@/apps/calendar/utils/recurringScope'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { useScreenSize } from '@/platform/phone-width'

const show = defineModel<boolean>({ required: true })

const {
  title,
  icon = 'lucide-repeat',
  options,
  confirmLabel,
  theme = 'gray',
  loading = false,
} = defineProps<{
  title: string
  icon?: string
  iconTheme?: 'amber' | 'blue' | 'red' | 'green'
  options: RecurringScopeOption[]
  confirmLabel: string
  theme?: 'gray' | 'red'
  loading?: boolean
}>()

const emit = defineEmits<{ confirm: [scope: RecurringScope] }>()

const scope = ref<RecurringScope>()

watch(
  () => show.value,
  (open) => {
    if (open) scope.value = options.find((option) => !option.disabled)?.value
  },
  { immediate: true },
)

const pick = (value: string | number | boolean | undefined) => {
  scope.value = options.find((option) => option.value === value)?.value
}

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
      <RadioGroup :model-value="scope" padded @update:model-value="pick">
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
