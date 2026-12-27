<template>
  <Dialog
    v-model:open="open"
    :title="__('Save your recovery codes')"
    size="md"
    icon="lucide-life-buoy"
    :dismissible="false"
    :show-close-button="false"
  >
    <div class="flex flex-col gap-5">
      <p class="text-p-base text-ink-gray-6">
        {{
          __(
            'Use a recovery code to sign in if you lose your other methods. Each code works once, and they won’t be shown again.',
          )
        }}
      </p>
      <ol
        class="grid grid-cols-2 gap-x-6 gap-y-2 rounded-6 bg-surface-gray-2 px-5 py-4 font-mono text-base tabular-nums text-ink-gray-8"
        :aria-label="__('Recovery codes')"
      >
        <li v-for="code in codes" :key="code" class="select-all text-center">{{ code }}</li>
      </ol>
    </div>
    <template #actions>
      <div class="flex flex-col gap-2 sm:flex-row sm:justify-between">
        <div class="flex gap-2">
          <Button
            class="max-sm:flex-1"
            :label="__('Copy')"
            icon-left="lucide-copy"
            @click="copyCodes"
          />
          <Button
            class="max-sm:flex-1"
            :label="__('Download')"
            icon-left="lucide-download"
            @click="downloadCodes"
          />
        </div>
        <Button :label="__('I’ve saved these codes')" variant="solid" @click="done" />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog } from 'frappe-ui'

import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  codes: readonly string[]
}>()
const emit = defineEmits<{ done: [] }>()

async function copyCodes() {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(props.codes.join('\n'))
    toast.success(__('Recovery codes copied'))
  }
}

function downloadCodes() {
  const content = [
    __('Frappe Suite recovery codes'),
    __('Keep these codes in a safe place. Each code works once.'),
    '',
    ...props.codes,
  ].join('\n')
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'suite-recovery-codes.txt'
  link.click()
  URL.revokeObjectURL(url)
}

function done() {
  open.value = false
  emit('done')
}
</script>
