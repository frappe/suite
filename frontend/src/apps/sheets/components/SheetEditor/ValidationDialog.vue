<template>
  <Dialog v-model:open="validationDialog.open" :title="__('Data validation')" size="sm">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Choose which values the selected cells accept.')
      }}</DialogDescription>
      <div class="sn-form-stack">
        <FormControl
          v-model="validationDialog.type"
          type="select"
          :label="__('Type')"
          :options="[
            { label: 'Checkbox', value: 'checkbox' },
            { label: 'List of items', value: 'list' },
            { label: 'Number', value: 'number' },
            { label: 'Text length', value: 'text_length' },
          ]"
        />

        <div v-if="validationDialog.type === 'list'" ref="vdListEl" class="sn-vd-list">
          <label class="sn-vd-list-label">{{ __('Items') }}</label>
          <div v-for="(item, i) in validationDialog.listItems" :key="i" class="sn-vd-item">
            <ColorPicker
              :model-value="item.color || ''"
              allow-default
              default-label="Automatic colour"
              :fallback="autoChipColor(i)"
              :title="__('Label colour')"
              @update:model-value="item.color = $event"
            >
              <template #trigger="{ toggle, open }">
                <button
                  type="button"
                  class="sn-vd-swatch"
                  :class="{ 'is-open': open }"
                  :style="{ background: item.color || autoChipColor(i) }"
                  :title="__('Label colour')"
                  @click="toggle()"
                />
              </template>
            </ColorPicker>
            <input
              v-model="item.label"
              class="sn-vd-item-input"
              :placeholder="__('Item')"
              @keydown.enter.prevent="addListItem(i)"
              @paste="onListPaste($event, i)"
            />
            <button
              type="button"
              class="sn-vd-item-x"
              :title="__('Remove item')"
              @click="removeListItem(i)"
            >
              <FeatherIcon name="x" class="sn-vd-item-xg" />
            </button>
          </div>
          <button type="button" class="sn-vd-add" @click="addListItem()">
            <FeatherIcon name="plus" class="sn-vd-add-g" /> {{ __('Add item') }}
          </button>
        </div>

        <FormControl
          v-if="['number', 'text_length'].includes(validationDialog.type)"
          v-model="validationDialog.operator"
          type="select"
          :label="__('Condition')"
          :options="[
            { label: 'Between', value: 'between' },
            { label: 'Not between', value: 'not_between' },
            { label: 'Greater than', value: 'gt' },
            { label: 'Greater than or equal', value: 'gte' },
            { label: 'Less than', value: 'lt' },
            { label: 'Less than or equal', value: 'lte' },
            { label: 'Equal to', value: 'eq' },
            { label: 'Not equal to', value: 'neq' },
          ]"
        />

        <div v-if="['number', 'text_length'].includes(validationDialog.type)" class="sn-vd-vals">
          <FormControl
            v-model="validationDialog.val1"
            type="number"
            :label="
              ['between', 'not_between'].includes(validationDialog.operator)
                ? __('Min')
                : __('Value')
            "
          />
          <FormControl
            v-if="['between', 'not_between'].includes(validationDialog.operator)"
            v-model="validationDialog.val2"
            type="number"
            :label="__('Max')"
          />
        </div>

        <p v-if="missing" class="sn-vd-missing">{{ missing }}</p>

        <FormControl
          v-model="validationDialog.message"
          :label="__('Error message (optional)')"
          :placeholder="__('This value is not allowed')"
        />

        <FormControl
          v-if="validationDialog.type !== 'checkbox'"
          v-model="validationDialog.severity"
          type="select"
          :label="__('When the value is invalid')"
          :options="[
            { label: 'Reject the input', value: 'reject' },
            { label: 'Allow, but show a warning', value: 'warn' },
          ]"
        />
      </div>
    </template>
    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button variant="solid" :disabled="Boolean(missing)" @click="confirmValidation">
          {{ __('Apply') }}
        </Button>
        <Button
          v-if="validationDialog.hasRule"
          variant="ghost"
          theme="red"
          @click="removeValidation"
          >{{ __('Remove rule') }}</Button
        >
        <Button @click="validationDialog.open = false">{{ __('Cancel') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, FormControl } from 'frappe-ui'
import { Icon as FeatherIcon } from 'frappe-ui/experimental'
import { DialogDescription } from 'reka-ui'
import { computed, nextTick, reactive, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { chipPaletteColor } from '../../canvas/chip-geometry'
import ColorPicker from './ColorPicker.vue'

export interface ValidationRule {
  type: string
  options?: string[]
  colors?: Record<string, string>
  operator?: string
  min?: number | undefined
  max?: number | undefined
  message?: string | undefined
  severity?: string | undefined
}

interface ListItem {
  label: string
  color: string
}

const emit = defineEmits<{ apply: [rule: ValidationRule]; remove: [] }>()

const vdListEl = ref<HTMLElement | null>(null)
const initialListItems: ListItem[] = []
const validationDialog = reactive({
  open: false,
  type: 'list',
  operator: 'between',
  val1: '',
  val2: '',
  listItems: initialListItems,
  message: '',
  severity: 'reject',
  hasRule: false,
})

function openRule(e: ValidationRule | null, hasRule = false) {
  validationDialog.hasRule = hasRule
  validationDialog.type = e?.type || 'list'
  validationDialog.operator = e?.operator || 'between'
  validationDialog.val1 = String(e?.min ?? '')
  validationDialog.val2 = String(e?.max ?? '')
  const opts = e?.options || []
  const colors = e?.colors || {}
  validationDialog.listItems = opts.length
    ? opts.map((o) => ({
        label: o,
        color: colors[o] || '',
      }))
    : [
        {
          label: '',
          color: '',
        },
      ]
  validationDialog.message = e?.message || ''
  validationDialog.severity = e?.severity || 'reject'
  validationDialog.open = true
}
defineExpose({ open: openRule })

function autoChipColor(i: number): string {
  return chipPaletteColor(i)
}
function addListItem(afterIdx?: number) {
  const row = {
    label: '',
    color: '',
  }
  if (afterIdx == null) validationDialog.listItems.push(row)
  else validationDialog.listItems.splice(afterIdx + 1, 0, row)
  focusListItem(afterIdx == null ? validationDialog.listItems.length - 1 : afterIdx + 1)
}
function removeListItem(i: number) {
  validationDialog.listItems.splice(i, 1)
  if (!validationDialog.listItems.length)
    validationDialog.listItems.push({
      label: '',
      color: '',
    })
}

function onListPaste(ev: ClipboardEvent, i: number) {
  const text = ev.clipboardData?.getData('text') || ''
  if (!/[,\n]/.test(text)) return
  ev.preventDefault()
  const parts = text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
  const item = validationDialog.listItems[i]
  if (!parts.length || !item) return
  item.label = parts[0] ?? ''
  validationDialog.listItems.splice(
    i + 1,
    0,
    ...parts.slice(1).map((label) => ({
      label,
      color: '',
    })),
  )
}
async function focusListItem(i: number) {
  await nextTick()
  vdListEl.value?.querySelectorAll<HTMLInputElement>('.sn-vd-item-input')?.[i]?.focus()
}

function buildRule(): ValidationRule {
  const msg = validationDialog.message.trim() || undefined
  const severity =
    validationDialog.type === 'checkbox'
      ? undefined
      : validationDialog.severity === 'warn'
        ? 'warn'
        : undefined
  if (validationDialog.type === 'checkbox') {
    return {
      type: 'checkbox',
      message: msg,
    }
  }
  if (validationDialog.type === 'list') {
    const options: string[] = []
    const colors: Record<string, string> = {}
    for (const it of validationDialog.listItems) {
      const label = it.label.trim()
      if (!label || options.includes(label)) continue
      options.push(label)
      if (it.color) colors[label] = it.color
    }
    const rule: ValidationRule = {
      type: 'list',
      options,
      message: msg,
      severity,
    }
    if (Object.keys(colors).length) rule.colors = colors
    return rule
  }
  const op = validationDialog.operator
  const v1 = parseFloat(validationDialog.val1)
  const v2 = parseFloat(validationDialog.val2)
  const min = isNaN(v1) ? undefined : v1
  const max = ['between', 'not_between'].includes(op) && !isNaN(v2) ? v2 : undefined
  return {
    type: validationDialog.type,
    operator: op,
    min,
    max,
    message: msg,
    severity,
  }
}
const missing = computed(() => {
  const { type, operator, val1, val2 } = validationDialog
  if (type === 'list') {
    return validationDialog.listItems.some((it) => it.label.trim())
      ? ''
      : __('Add at least one item.')
  }
  if (type !== 'number' && type !== 'text_length') return ''
  const filled = (v: string) => !isNaN(parseFloat(v))
  if (['between', 'not_between'].includes(operator)) {
    return filled(val1) && filled(val2) ? '' : __('Enter both Min and Max.')
  }
  return filled(val1) ? '' : __('Enter a value.')
})

function confirmValidation() {
  if (missing.value) return
  const rule = buildRule()
  validationDialog.open = false
  emit('apply', rule)
}
function removeValidation() {
  validationDialog.open = false
  emit('remove')
}
</script>

<style scoped>
.sn-form-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sn-vd-vals {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.sn-vd-missing {
  margin: 0;
  font-size: 12px;
  color: var(--ink-gray-5);
}

.sn-vd-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.sn-vd-list-label {
  font-size: 12px;
  color: var(--ink-gray-5);
}
.sn-vd-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sn-vd-swatch {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: 1px solid var(--outline-gray-2);
  cursor: pointer;
  padding: 0;
}
.sn-vd-swatch:hover,
.sn-vd-swatch.is-open {
  box-shadow:
    0 0 0 2px var(--surface-base),
    0 0 0 3.5px var(--outline-gray-4);
}
.sn-vd-item-input {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 10px;
  font-size: 13px;
  border: 1px solid var(--outline-gray-2);
  border-radius: 8px;
  color: var(--ink-gray-9);
  background: var(--surface-base);
  outline: none;
}
.sn-vd-item-input:focus {
  border-color: var(--outline-gray-4);
}
.sn-vd-item-x {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: var(--ink-gray-5);
  cursor: pointer;
}
.sn-vd-item-x:hover {
  background: var(--surface-gray-2);
  color: var(--ink-gray-8);
}
.sn-vd-item-xg {
  width: 15px;
  height: 15px;
}
.sn-vd-add {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
  padding: 4px 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-gray-7);
  background: transparent;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}
.sn-vd-add:hover {
  background: var(--surface-gray-2);
  color: var(--ink-gray-9);
}
.sn-vd-add-g {
  width: 14px;
  height: 14px;
}
</style>
