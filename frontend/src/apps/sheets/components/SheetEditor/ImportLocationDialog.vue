<template>
  <Dialog v-model:open="show" :title="__('Import file')" size="sm">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose where the data from the file goes in this spreadsheet.')
      }}</DialogDescription>
      <div class="flex flex-col gap-4">
        <div class="flex flex-col gap-1.5">
          <span class="text-xs text-ink-gray-5">{{ __('File') }}</span>
          <span class="truncate text-base text-ink-gray-8">{{ fileName }}</span>
        </div>
        <FormControl
          v-model="where"
          type="select"
          :label="__('Import location')"
          :options="choices"
        />
      </div>
    </template>
    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button variant="solid" :label="__('Import data')" @click="settle(where)" />
        <Button :label="__('Cancel')" @click="settle(null)" />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, FormControl } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import { DEFAULT_LOCATION, importLocations, type ImportLocation } from './importLocation'

const show = ref(false)
const fileName = ref('')
const sheets = ref(1)
const where = ref<ImportLocation>(DEFAULT_LOCATION)
const choices = computed(() => importLocations(sheets.value))
let answer: ((where: ImportLocation | null) => void) | null = null

watch(show, (isOpen) => {
  if (!isOpen) settle(null)
})

function ask(file: { name: string; sheets: number }): Promise<ImportLocation | null> {
  settle(null)
  fileName.value = file.name
  sheets.value = file.sheets
  where.value = DEFAULT_LOCATION
  show.value = true
  return new Promise((resolve) => (answer = resolve))
}

function settle(picked: ImportLocation | null) {
  show.value = false
  const resolve = answer
  answer = null
  resolve?.(picked)
}

defineExpose({ ask })
</script>
