<template>
  <Dialog v-model:open="show" :title="__('Named ranges')" size="lg">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Add, edit or remove names for cell ranges.')
      }}</DialogDescription>
      <div class="flex flex-col gap-5">
        <div class="flex flex-col gap-2">
          <h3 class="text-base-medium text-ink-gray-8">
            {{ editing ? __('Edit named range') : __('Add named range') }}
          </h3>
          <div class="grid grid-cols-[1.2fr_1fr_1fr_auto] items-end gap-2.5">
            <FormControl
              v-model="form.name"
              type="text"
              :label="__('Name')"
              :placeholder="__('e.g. Revenue')"
            />
            <FormControl
              type="select"
              :label="__('Sheet')"
              :model-value="form.sheet"
              :options="sheetOptions"
              @update:model-value="(v: string) => (form.sheet = v)"
            />
            <FormControl
              v-model="form.range"
              type="text"
              :label="__('Range')"
              :placeholder="__('e.g. B2:B100')"
            />
            <div class="flex gap-1.5">
              <Button v-if="editing" @click="_resetForm">{{ __('Cancel') }}</Button>
              <Button variant="solid" :disabled="!_canSubmit" @click="_submit">
                {{ editing ? __('Save') : __('Add') }}
              </Button>
            </div>
          </div>
          <ErrorMessage :message="formError" />
          <p class="text-p-sm text-ink-gray-6">
            {{
              __(
                'Names must start with a letter or "_" and contain only letters, digits, and "_". They can\'t look like cell references or collide with built-in functions.',
              )
            }}
          </p>
        </div>

        <div class="flex flex-col gap-2">
          <h3 class="text-base-medium text-ink-gray-8">{{ __('Existing') }}</h3>
          <div
            v-if="!entries.length"
            class="rounded-4 bg-surface-gray-1 p-4 text-center text-sm text-ink-gray-5"
          >
            {{ __('No named ranges defined yet.') }}
          </div>
          <div v-else class="overflow-hidden rounded-4 border border-outline-gray-2">
            <div class="nr-row bg-surface-gray-1 text-sm text-ink-gray-5">
              <div>{{ __('Name') }}</div>
              <div>{{ __('Sheet') }}</div>
              <div>{{ __('Range') }}</div>
              <div></div>
            </div>
            <div v-for="e in entries" :key="e.name" class="nr-row text-sm text-ink-gray-8">
              <div>
                <code class="font-mono text-xs text-ink-gray-9">{{ e.name }}</code>
              </div>
              <div class="text-ink-gray-7">{{ e.sheet || __('(current)') }}</div>
              <div>
                <code class="font-mono text-xs text-ink-gray-9">{{ e.range }}</code>
              </div>
              <div class="flex justify-end gap-1">
                <Button
                  :aria-label="__('Edit {0}', [String(e.name)])"
                  size="sm"
                  variant="ghost"
                  icon="lucide-edit-2"
                  @click="_edit(e)"
                  :tooltip="__('Edit')"
                />
                <Button
                  :aria-label="__('Delete {0}', [String(e.name)])"
                  size="sm"
                  variant="ghost"
                  icon="lucide-trash-2"
                  @click="_delete(e)"
                  theme="red"
                  :tooltip="__('Delete')"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button variant="solid" @click="show = false">{{ __('Done') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, reactive, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import type { NamedRange, NamedRangeResult } from '../../engine/named-ranges.js'

interface NamedRangesStore {
  setOnChange?: (cb: () => void) => void
  list: () => NamedRange[]
  add: (payload: NamedRange) => NamedRangeResult | undefined
  update: (name: string, payload: NamedRange) => NamedRangeResult | undefined
  remove: (name: string) => void
}

const props = withDefaults(
  defineProps<{
    modelValue?: boolean
    namedRanges: NamedRangesStore
    sheetNames?: string[]
    currentSheet?: string
  }>(),
  {
    modelValue: false,
    sheetNames: () => [],
    currentSheet: '',
  },
)
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  changed: []
}>()

const show = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const _version = ref(0)
props.namedRanges.setOnChange?.(() => {
  _version.value++
})

const entries = computed(() => {
  void _version.value
  return [...props.namedRanges.list()].sort((a, b) => a.name.localeCompare(b.name))
})

const sheetOptions = computed(() => {
  const opts = props.sheetNames.map((n) => ({ label: n, value: n }))
  return [{ label: '(current)', value: '' }, ...opts]
})

const editing = ref<string | null>(null)
const form = reactive({ name: '', sheet: '', range: '' })
const formError = ref('')

watch(show, (open) => {
  if (open) {
    _resetForm()
  }
})

const _canSubmit = computed(() => form.name.trim().length > 0 && form.range.trim().length > 0)

function _resetForm() {
  editing.value = null
  form.name = ''
  form.sheet = props.currentSheet || ''
  form.range = ''
  formError.value = ''
}

function _edit(e: NamedRange) {
  editing.value = e.name
  form.name = e.name
  form.sheet = e.sheet || ''
  form.range = e.range
  formError.value = ''
}

function _delete(e: NamedRange) {
  dialog.danger({
    title: __('Delete named range "{0}"?', [e.name]),
    message: __('Formulas that use this name will show #NAME?.'),
    confirmLabel: __('Delete'),
    onConfirm: () => {
      props.namedRanges.remove(e.name)
      emit('changed')
    },
  })
}

function _submit() {
  const payload = { name: form.name.trim(), sheet: form.sheet || '', range: form.range.trim() }
  const result = editing.value
    ? props.namedRanges.update(editing.value, payload)
    : props.namedRanges.add(payload)
  if (result && 'error' in result) {
    formError.value = result.error
    return
  }
  emit('changed')
  _resetForm()
}
</script>

<style scoped>
.nr-row {
  @apply grid grid-cols-[1.2fr_1fr_1fr_auto] items-center gap-3 border-b border-outline-gray-2 px-3 py-2 last:border-b-0;
}
</style>
