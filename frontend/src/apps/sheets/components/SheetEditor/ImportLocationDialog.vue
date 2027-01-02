<template>
  <Dialog v-model:open="show" :title="__('Import file')" size="md">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose where the data from the file goes in this spreadsheet.')
      }}</DialogDescription>
      <div class="flex flex-col gap-4">
        <div class="flex items-center gap-3 rounded-4 bg-surface-gray-1 px-3 py-2.5">
          <span
            :class="[
              isBook ? 'lucide-file-spreadsheet' : 'lucide-file-text',
              'size-4 shrink-0 text-ink-gray-5',
            ]"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate text-base text-ink-gray-8">{{ file.name }}</span>
          <span v-if="fileMeta" class="shrink-0 text-sm text-ink-gray-5">{{ fileMeta }}</span>
        </div>
        <RadioGroup
          :model-value="where"
          orientation="vertical"
          autofocus
          :label="__('Where should it go?')"
          @update:model-value="choose"
          @keydown.enter.prevent="settle(where)"
        >
          <Radio
            v-for="choice in choices"
            :key="choice.value"
            :value="choice.value"
            :label="choice.label"
            :disabled="choice.disabled"
            :description="
              choice.disabled
                ? __('Only for files with one sheet.')
                : importResult(choice.value, file)
            "
          />
        </RadioGroup>
      </div>
    </template>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="settle(null)" />
        <Button
          variant="solid"
          :theme="where === 'replaceBook' ? 'red' : 'gray'"
          :label="where === 'replaceBook' ? __('Replace and import') : __('Import')"
          @click="settle(where)"
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, Radio, RadioGroup, type RadioValue } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import {
  DEFAULT_LOCATION,
  importLocations,
  importResult,
  type ImportFileInfo,
  type ImportLocation,
} from './importLocation'

const show = ref(false)
const file = ref<ImportFileInfo>({ name: '', sheets: 1 })
const where = ref<ImportLocation>(DEFAULT_LOCATION)
const choices = computed(() => importLocations(file.value.sheets))
let answer: ((where: ImportLocation | null) => void) | null = null

watch(show, (isOpen) => {
  if (!isOpen) settle(null)
})

const isBook = computed(
  () => file.value.sheets > 1 || /\.(xlsx|xlsm|xls|ods)$/i.test(file.value.name),
)
const fileMeta = computed(() => {
  const { sheets, rows } = file.value
  const tabs = sheets === 1 ? __('1 sheet') : __('{0} sheets', [sheets])
  return rows === undefined
    ? tabs
    : `${tabs} · ${rows === 1 ? __('1 row') : __('{0} rows', [rows])}`
})

function ask(info: ImportFileInfo): Promise<ImportLocation | null> {
  settle(null)
  file.value = info
  where.value = DEFAULT_LOCATION
  show.value = true
  return new Promise((resolve) => (answer = resolve))
}

function choose(value: RadioValue | undefined) {
  const choice = choices.value.find((candidate) => candidate.value === value)
  if (choice) where.value = choice.value
}

function settle(picked: ImportLocation | null) {
  show.value = false
  const resolve = answer
  answer = null
  resolve?.(picked)
}

defineExpose({ ask })
</script>
