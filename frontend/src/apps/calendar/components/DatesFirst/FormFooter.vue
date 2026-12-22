<template>
  <Teleport defer :to="to ?? 'body'" :disabled="!to || !active">
    <Button
      v-if="touch"
      variant="solid"
      size="lg"
      :class="PHONE_ACTION"
      :label="touchLabel ?? label"
      :disabled
      :loading
      class="w-full"
      @click="emit('submit')"
    />
    <Tooltip v-else :text="hint" :disabled="!hint">
      <div class="ml-auto flex gap-2">
        <slot />
        <Button
          variant="solid"
          :label
          :disabled
          :loading
          class="min-w-16"
          @click="emit('submit')"
        />
      </div>
    </Tooltip>
  </Teleport>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'

import { PHONE_ACTION } from '@/platform/phone-width'

const {
  to,
  active = true,
  touch = false,
  label,
  touchLabel,
  disabled = false,
  loading = false,
  hint = '',
} = defineProps<{
  to: HTMLElement | null
  active?: boolean
  touch?: boolean
  label: string
  touchLabel?: string
  disabled?: boolean
  loading?: boolean
  hint?: string
}>()
const emit = defineEmits<{ submit: [] }>()
</script>
