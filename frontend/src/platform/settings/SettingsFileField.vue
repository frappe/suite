<template>
  <div class="space-y-1.5">
    <FormLabel :id="inputId" :label />
    <input :id="inputId" ref="input" type="file" class="hidden" :accept @change="onPicked" />
    <div class="flex items-center gap-2">
      <Button class="shrink-0" :label="buttonLabel" :loading="isUploading" @click="openPicker" />
      <Button
        v-if="isUploading"
        class="shrink-0"
        :label="__('Cancel upload')"
        variant="ghost"
        @click="controller?.abort()"
      />
      <span class="truncate text-base" :class="nameInk">{{ shownName }}</span>
    </div>
    <p v-if="description" class="text-p-sm text-ink-gray-6">{{ description }}</p>
    <ErrorMessage :message="error" />
  </div>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormLabel } from 'frappe-ui'
import { computed, onScopeDispose, ref, shallowRef, useId, useTemplateRef } from 'vue'

import { failureText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  label: string
  description?: string
  accept?: string
  upload: (file: File, signal: AbortSignal) => Promise<unknown>
  progress?: number
}>()

const inputId = useId()
const input = useTemplateRef<HTMLInputElement>('input')
const fileName = ref('')
const controller = shallowRef<AbortController>()
const isUploading = computed(() => controller.value !== undefined)
const error = ref<string>()
onScopeDispose(() => controller.value?.abort())

const buttonLabel = computed(() => {
  if (isUploading.value) {
    return __('Uploading ({0}%)', [props.progress ?? 0])
  }

  return __('Choose file')
})
const shownName = computed(() => fileName.value || __('No file chosen'))
const nameInk = computed(() => (fileName.value ? 'text-ink-gray-8' : 'text-ink-gray-5'))

function openPicker() {
  input.value?.click()
}

function reasonOf(failure: unknown) {
  if (failure instanceof Error) {
    return failureText(failure)
  }

  return __('Upload failed.')
}

async function onPicked() {
  const file = input.value?.files?.[0]
  if (!input.value || !file) {
    return
  }

  input.value.value = ''
  const current = new AbortController()
  fileName.value = file.name
  error.value = undefined
  controller.value = current
  try {
    await props.upload(file, current.signal)
  } catch (failure) {
    fileName.value = ''
    if (!current.signal.aborted) error.value = reasonOf(failure)
  } finally {
    controller.value = undefined
  }
}
</script>
