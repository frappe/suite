<template>
  <div class="sn-toolbar">
    <template v-if="$slots.menus">
      <slot name="menus" />
      <div class="sn-vr sn-menus-vr" />
    </template>
    <DefineGroup v-slot="{ name }">
      <template v-if="name === 'history'">
        <Button
          :aria-label="__('Undo')"
          variant="ghost"
          size="sm"
          icon="lucide-undo-2"
          :tooltip="__('Undo (Ctrl+Z)')"
          :disabled="!canUndo"
          @click="emit('undo')"
        />
        <Button
          :aria-label="__('Redo')"
          variant="ghost"
          size="sm"
          icon="lucide-redo-2"
          :tooltip="__('Redo (Ctrl+Y)')"
          :disabled="!canRedo"
          @click="emit('redo')"
        />
        <Button
          :aria-label="__('Format painter')"
          :aria-pressed="isPaintingFormat"
          :variant="isPaintingFormat ? 'subtle' : 'ghost'"
          size="sm"
          icon="lucide-paint-roller"
          :tooltip="__('Format painter')"
          @click="emit('toggle-format-painter')"
        />
        <Button
          :aria-label="__('Clear formatting')"
          variant="ghost"
          size="sm"
          icon="lucide-remove-formatting"
          :tooltip="__('Clear formatting (Ctrl+\\)')"
          @click="emit('clear-formatting')"
        />
      </template>

      <template v-else-if="name === 'number'">
        <Dropdown :options="numberFormatDropdownOptions">
          <template #default="{ open }">
            <Button
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :aria-label="__('Number format: {0}', [numberFormatLabel])"
              :tooltip="__('Number format: {0}', [numberFormatLabel])"
              >123</Button
            >
          </template>
        </Dropdown>
        <Dropdown :options="currencyDropdownOptions">
          <template #default="{ open }">
            <Button
              :variant="activeNumberFormatType === 'currency' || open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :aria-pressed="activeNumberFormatType === 'currency'"
              :aria-label="__('Currency: {0}', [activeCurrencySymbol])"
              :tooltip="__('Currency')"
            >
              <span class="size-4" :class="currencyIcon" aria-hidden="true" />
            </Button>
          </template>
        </Dropdown>
        <Button
          :variant="activeNumberFormatType === 'percentage' ? 'subtle' : 'ghost'"
          size="sm"
          icon="lucide-percent"
          :aria-label="__('Percent')"
          :aria-pressed="activeNumberFormatType === 'percentage'"
          :tooltip="__('Percent')"
          @click="emit('number-format', 'percentage')"
        />
        <Button
          :aria-label="__('Fewer decimal places')"
          variant="ghost"
          size="sm"
          icon="lucide-decimals-arrow-left"
          :tooltip="__('Fewer decimal places')"
          @click="emit('adjust-decimals', -1)"
        />
        <Button
          :aria-label="__('More decimal places')"
          variant="ghost"
          size="sm"
          icon="lucide-decimals-arrow-right"
          :tooltip="__('More decimal places')"
          @click="emit('adjust-decimals', +1)"
        />
      </template>

      <template v-else-if="name === 'font'">
        <Dropdown :options="fontFamilyDropdownOptions">
          <template #default="{ open }">
            <Button
              class="sn-font-family"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :aria-label="__('Font: {0}', [fontFamilyLabel])"
              :tooltip="__('Font')"
            >
              <span class="min-w-0 truncate">{{ fontFamilyLabel }}</span>
            </Button>
          </template>
        </Dropdown>
      </template>

      <div v-else-if="name === 'size'" class="sn-font-size">
        <Button
          :aria-label="__('Decrease font size')"
          variant="ghost"
          size="sm"
          icon="lucide-minus"
          :tooltip="__('Decrease font size')"
          :disabled="fontSize <= FONT_MIN"
          @click="emit('adjust-font-size', -1)"
        />
        <Popover v-model:open="sizesOpen" trigger="manual" :auto-focus="false" align="center">
          <template #trigger>
            <div class="sn-font-size-field">
              <Tooltip :text="__('Font size')">
                <TextInput
                  type="number"
                  size="sm"
                  variant="ghost"
                  :aria-label="__('Font size')"
                  :model-value="typedSize ?? fontSize"
                  :min="FONT_MIN"
                  :max="FONT_MAX"
                  @click="sizesOpen = true"
                  @input="typedSize = ($event.target as HTMLInputElement).value"
                  @change="applyTypedSize"
                  @blur="typedSize = null"
                  @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                />
              </Tooltip>
            </div>
          </template>
          <div class="sn-font-sizes" role="group" :aria-label="__('Font size')">
            <ItemListRow
              v-for="n in FONT_SIZES"
              :key="n"
              as="button"
              type="button"
              class="text-center tabular-nums"
              :selected="n === fontSize"
              :active="n === hoveredSize"
              :aria-current="n === fontSize || undefined"
              @mouseenter="hoveredSize = n"
              @mouseleave="hoveredSize = null"
              @mousedown.prevent
              @click="setFontSize(n)"
            >
              {{ n }}
            </ItemListRow>
          </div>
        </Popover>
        <Button
          :aria-label="__('Increase font size')"
          variant="ghost"
          size="sm"
          icon="lucide-plus"
          :tooltip="__('Increase font size')"
          :disabled="fontSize >= FONT_MAX"
          @click="emit('adjust-font-size', 1)"
        />
      </div>

      <template v-else-if="name === 'text'">
        <Button
          :aria-label="__('Bold')"
          :variant="activeFormat.bold ? 'subtle' : 'ghost'"
          :aria-pressed="!!activeFormat.bold"
          size="sm"
          icon="lucide-bold"
          :tooltip="__('Bold (Ctrl+B)')"
          @click="emit('toggle-format', 'bold')"
        />
        <Button
          :aria-label="__('Italic')"
          :variant="activeFormat.italic ? 'subtle' : 'ghost'"
          :aria-pressed="!!activeFormat.italic"
          size="sm"
          icon="lucide-italic"
          :tooltip="__('Italic (Ctrl+I)')"
          @click="emit('toggle-format', 'italic')"
        />
        <Button
          :aria-label="__('Underline')"
          :variant="activeFormat.underline ? 'subtle' : 'ghost'"
          :aria-pressed="!!activeFormat.underline"
          size="sm"
          icon="lucide-underline"
          :tooltip="__('Underline (Ctrl+U)')"
          @click="emit('toggle-format', 'underline')"
        />
        <Button
          :aria-label="__('Strikethrough')"
          :variant="activeFormat.strikethrough ? 'subtle' : 'ghost'"
          :aria-pressed="!!activeFormat.strikethrough"
          size="sm"
          icon="lucide-strikethrough"
          :tooltip="__('Strikethrough (Ctrl+Shift+X)')"
          @click="emit('toggle-format', 'strikethrough')"
        />
      </template>

      <template v-else-if="name === 'colour'">
        <ColorPicker
          :model-value="activeFormat.color || ''"
          allow-default
          :default-label="__('Default text color')"
          :title="__('Text colour')"
          fallback="#171717"
          @update:model-value="emit('set-color', 'color', $event)"
        >
          <template #trigger="{ toggle, open }">
            <Tooltip :text="__('Text colour')">
              <button
                type="button"
                class="sn-swatch-btn"
                :class="{ 'is-open': open }"
                :aria-label="__('Text colour')"
                @click="toggle()"
              >
                <span class="sn-swatch">
                  <span class="lucide-type sn-swatch-glyph" aria-hidden="true" />
                  <span
                    class="sn-swatch-underline"
                    :style="{ background: activeFormat.color || 'var(--ink-gray-7)' }"
                  ></span>
                </span>
                <span class="lucide-chevron-down size-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </template>
        </ColorPicker>
        <ColorPicker
          :model-value="activeFormat.backgroundColor || ''"
          allow-default
          :default-label="__('No fill')"
          :title="__('Fill colour')"
          fallback="#ffffff"
          @update:model-value="emit('set-color', 'backgroundColor', $event)"
        >
          <template #trigger="{ toggle, open }">
            <Tooltip :text="__('Fill colour')">
              <button
                type="button"
                class="sn-swatch-btn"
                :class="{ 'is-open': open }"
                :aria-label="__('Fill colour')"
                @click="toggle()"
              >
                <span class="sn-swatch">
                  <span class="lucide-paint-bucket sn-swatch-glyph" aria-hidden="true" />
                  <span
                    class="sn-swatch-underline sn-swatch-fill"
                    :style="{ background: activeFormat.backgroundColor || 'var(--surface-base)' }"
                  ></span>
                </span>
                <span class="lucide-chevron-down size-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          </template>
        </ColorPicker>
        <Popover side="bottom" align="start">
          <template #trigger="{ open }">
            <Button
              :aria-label="__('Borders')"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :tooltip="__('Borders')"
            >
              <span class="lucide-grid-2x2 size-4" aria-hidden="true" />
            </Button>
          </template>
          <div class="sn-borders">
            <div class="sn-borders-grid">
              <Button
                v-for="preset in BORDER_PRESETS"
                :key="preset.key"
                variant="ghost"
                size="sm"
                :icon="preset.icon"
                :aria-label="preset.label"
                :tooltip="preset.label"
                @click="emit('apply-border', preset.key)"
              />
            </div>
            <div class="sn-borders-rule" />
            <div class="sn-borders-label">{{ __('Border colour') }}</div>
            <div class="sn-borders-colours">
              <button
                v-for="c in BORDER_COLOURS"
                :key="c"
                type="button"
                class="sn-borders-dot"
                :class="{ sel: c === borderColor.toLowerCase() }"
                :style="{ background: c }"
                :aria-label="__('Border colour {0}', [c])"
                :aria-pressed="c === borderColor.toLowerCase()"
                @click="emit('update:borderColor', c)"
              />
              <Tooltip :text="__('Custom colour')">
                <label
                  class="sn-borders-dot sn-borders-custom"
                  :class="{ sel: !BORDER_COLOURS.includes(borderColor.toLowerCase()) }"
                  :style="
                    BORDER_COLOURS.includes(borderColor.toLowerCase())
                      ? undefined
                      : { background: borderColor }
                  "
                >
                  <span
                    v-if="BORDER_COLOURS.includes(borderColor.toLowerCase())"
                    class="lucide-plus size-3"
                    aria-hidden="true"
                  />
                  <input
                    type="color"
                    :aria-label="__('Custom border colour')"
                    :value="borderColor"
                    @input="emit('update:borderColor', ($event.target as HTMLInputElement).value)"
                  />
                </label>
              </Tooltip>
            </div>
            <div class="sn-borders-rule" />
            <div class="sn-borders-label">{{ __('Line') }}</div>
            <div class="sn-borders-lines">
              <Button
                v-for="line in BORDER_LINES"
                :key="line.style"
                :variant="line.style === borderStyle ? 'subtle' : 'ghost'"
                size="sm"
                :aria-label="line.label"
                :aria-pressed="line.style === borderStyle"
                :tooltip="line.label"
                @click="emit('update:borderStyle', line.style)"
              >
                <span class="sn-borders-line" :class="`sn-borders-line--${line.style}`" />
              </Button>
            </div>
          </div>
        </Popover>
      </template>

      <template v-else-if="name === 'cells'">
        <Button
          :aria-label="__('Merge cells')"
          variant="ghost"
          size="sm"
          icon="lucide-table-cells-merge"
          :tooltip="__('Merge or unmerge cells')"
          @click="emit('merge')"
        />
        <Dropdown :options="alignDropdownOptions">
          <template #default="{ open }">
            <Button
              :aria-label="__('Alignment')"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :tooltip="__('Alignment')"
            >
              <span class="size-4" :class="hAlignIcon" aria-hidden="true" />
            </Button>
          </template>
        </Dropdown>
        <Dropdown :options="textWrapDropdownOptions">
          <template #default="{ open }">
            <Button
              :aria-label="__('Text wrapping')"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon-right="lucide-chevron-down"
              :tooltip="__('Text wrapping')"
            >
              <span class="size-4" :class="textWrapIcon" aria-hidden="true" />
            </Button>
          </template>
        </Dropdown>
      </template>

      <template v-else-if="name === 'insert'">
        <Button
          :aria-label="__('Link')"
          variant="ghost"
          size="sm"
          icon="lucide-link"
          :tooltip="__('Link')"
          :disabled="readOnly"
          @click="emit('insert-link')"
        />
        <Button
          v-if="openComments"
          :aria-label="__('Comment')"
          variant="ghost"
          size="sm"
          icon="lucide-message-square-plus"
          :tooltip="__('Comment')"
          @click="openComments()"
        />
        <Button
          :aria-label="__('Chart')"
          variant="ghost"
          size="sm"
          icon="lucide-chart-bar"
          :tooltip="__('Chart')"
          :disabled="readOnly"
          @click="emit('insert-chart')"
        />
      </template>

      <template v-else-if="name === 'data'">
        <Button
          :aria-label="__('Filter')"
          :aria-pressed="showSortFilter"
          :variant="showSortFilter ? 'subtle' : 'ghost'"
          size="sm"
          icon="lucide-funnel"
          :tooltip="__('Filter')"
          @click="emit('update:showSortFilter', !showSortFilter)"
        />
      </template>
    </DefineGroup>

    <div ref="toolsRef" class="sn-toolbar-tools">
      <div
        v-for="(name, i) in GROUPS"
        :key="name"
        :ref="(el) => keepGroup(i, el)"
        class="sn-group"
        :class="[{ 'sn-out': i >= fit }, name !== 'insert' && tools]"
        :data-tool-group="name"
        :aria-hidden="i >= fit || undefined"
        :aria-disabled="(name !== 'insert' && readOnly) || undefined"
      >
        <div v-if="i > 0" class="sn-vr" />
        <ReuseGroup :name="name" />
      </div>
      <div v-if="fit < GROUPS.length" class="sn-more-slot">
        <Popover side="bottom" align="end">
          <template #trigger="{ open }">
            <Button
              :aria-label="__('More tools')"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon="lucide-ellipsis"
              :tooltip="__('More tools')"
            />
          </template>
          <div class="sn-more">
            <div
              v-for="name in GROUPS.slice(fit)"
              :key="name"
              class="sn-group sn-more-row"
              :class="name !== 'insert' && tools"
              :data-tool-group="name"
              :aria-disabled="(name !== 'insert' && readOnly) || undefined"
            >
              <ReuseGroup :name="name" />
            </div>
          </div>
        </Popover>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import {
  Button,
  Dropdown,
  ItemListRow,
  Popover,
  TextInput,
  Tooltip,
  type DropdownOptions,
} from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

import { DEFAULT_FONT_SIZE } from '../../canvas/constants.js'
import ColorPicker from './ColorPicker.vue'
import { fitGroups } from './toolbarFit'

type ActiveFormat = {
  fontSize?: number
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  color?: string
  backgroundColor?: string
}
type BorderPreset = 'all' | 'outside' | 'inner' | 'top' | 'bottom' | 'left' | 'right' | 'none'
type BorderLine = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted'

const props = defineProps<{
  readOnly: boolean
  activeFormat: ActiveFormat
  numberFormatDropdownOptions: DropdownOptions
  numberFormatLabel: string
  currencyDropdownOptions: DropdownOptions
  activeNumberFormatType: string
  activeCurrencySymbol: string
  alignDropdownOptions: DropdownOptions
  hAlignIcon: string
  canUndo: boolean
  canRedo: boolean
  isPaintingFormat: boolean
  showSortFilter: boolean
  textWrapDropdownOptions: DropdownOptions
  textWrapIcon: string
  borderColor: string
  borderStyle: string
  fontFamilyDropdownOptions: { label: string; selected?: boolean; onClick: () => void }[]
  fontFamilyLabel: string
  openComments?: (() => void) | null
}>()
const emit = defineEmits<{
  'number-format': [type: 'percentage']
  'adjust-decimals': [delta: number]
  'adjust-font-size': [delta: number]
  'set-font-size': [px: number]
  'toggle-format': [key: 'bold' | 'italic' | 'underline' | 'strikethrough']
  'set-color': [key: 'color' | 'backgroundColor', value: string]
  'update:borderColor': [value: string]
  'update:borderStyle': [value: BorderLine]
  'apply-border': [preset: BorderPreset]
  'clear-formatting': []
  undo: []
  redo: []
  'toggle-format-painter': []
  'update:showSortFilter': [on: boolean]
  merge: []
  'insert-link': []
  'insert-chart': []
}>()

const tools = computed(() => ({ 'sn-tools--readonly': props.readOnly }))

const GROUPS = [
  'history',
  'number',
  'font',
  'size',
  'text',
  'colour',
  'cells',
  'insert',
  'data',
] as const
type ToolGroup = (typeof GROUPS)[number]
const [DefineGroup, ReuseGroup] = createReusableTemplate<{ name: ToolGroup }>()

const MORE_WIDTH = 28
const GAP = 2
const toolsEl = useTemplateRef<HTMLElement>('toolsRef')
const groupEls: (HTMLElement | null)[] = []
const fit = ref<number>(GROUPS.length)
function keepGroup(index: number, el: unknown) {
  groupEls[index] = el instanceof HTMLElement ? el : null
}
function layout() {
  const room = toolsEl.value?.clientWidth ?? 0
  if (room <= 0) {
    fit.value = GROUPS.length
    return
  }
  fit.value = fitGroups(
    GROUPS.map((_, i) => groupEls[i]?.offsetWidth ?? 0),
    room,
    MORE_WIDTH,
    GAP,
  )
}
let sizes: ResizeObserver | null = null
onMounted(async () => {
  sizes = new ResizeObserver(() => layout())
  if (toolsEl.value) sizes.observe(toolsEl.value)
  for (const el of groupEls) if (el) sizes.observe(el)
  layout()
  await nextTick()
  layout()
})
onBeforeUnmount(() => sizes?.disconnect())

const BORDER_PRESETS: { key: BorderPreset; label: string; icon: string }[] = [
  { key: 'all', label: __('All borders'), icon: 'lucide-grid-2x2' },
  { key: 'outside', label: __('Outside borders'), icon: 'lucide-square' },
  { key: 'inner', label: __('Inner borders'), icon: 'lucide-grid-2x2-plus' },
  { key: 'top', label: __('Top border'), icon: 'lucide-panel-top' },
  { key: 'bottom', label: __('Bottom border'), icon: 'lucide-panel-bottom' },
  { key: 'left', label: __('Left border'), icon: 'lucide-panel-left' },
  { key: 'right', label: __('Right border'), icon: 'lucide-panel-right' },
  { key: 'none', label: __('No border'), icon: 'lucide-square-dashed' },
]
const BORDER_COLOURS = ['#000000', '#6b7280', '#dc2626', '#ea580c', '#16a34a', '#2563eb', '#7c3aed']
const BORDER_LINES: { style: BorderLine; label: string }[] = [
  { style: 'thin', label: __('Thin') },
  { style: 'medium', label: __('Medium') },
  { style: 'thick', label: __('Thick') },
  { style: 'dashed', label: __('Dashed') },
  { style: 'dotted', label: __('Dotted') },
]

const FONT_MIN = 8
const FONT_MAX = 72
const FONT_SIZES = [8, 9, 10, 11, 12, 14, 18, 24, 36]
const fontSize = computed(() => props.activeFormat.fontSize || DEFAULT_FONT_SIZE)
const sizesOpen = ref(false)
const hoveredSize = ref<number | null>(null)
const typedSize = ref<string | null>(null)

function setFontSize(n: number) {
  typedSize.value = null
  sizesOpen.value = false
  if (n !== fontSize.value) emit('set-font-size', n)
}
function applyTypedSize() {
  sizesOpen.value = false
  if (typedSize.value === null) return
  const n = parseInt(typedSize.value, 10)
  if (Number.isFinite(n)) setFontSize(Math.max(FONT_MIN, Math.min(FONT_MAX, n)))
  else setFontSize(fontSize.value)
}

const CURRENCY_ICONS = new Map<string, string>(
  Object.entries({
    $: 'lucide-dollar-sign',
    '€': 'lucide-euro',
    '£': 'lucide-pound-sterling',
    '₹': 'lucide-indian-rupee',
    '¥': 'lucide-japanese-yen',
  }),
)
const currencyIcon = computed(
  () => CURRENCY_ICONS.get(props.activeCurrencySymbol) ?? 'lucide-dollar-sign',
)
</script>

<style scoped>
.sn-toolbar {
  container: sn-pill / inline-size;
  display: flex;
  align-items: center;
  gap: 2px;
  height: 36px;
  margin: 0 8px 6px;
  padding: 0 6px;
  border-radius: 9999px;
  background: var(--surface-gray-1);
  flex-shrink: 0;
}
.sn-toolbar-tools {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}
.sn-more {
  --sn-bar-hover: var(--surface-gray-2);
  --sn-bar-on: var(--surface-gray-3);
  --sn-bar-on-edge: transparent;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 2px;
}
.sn-more-row + .sn-more-row {
  padding-top: 2px;
  border-top: 1px solid var(--outline-gray-1);
}
.sn-more-slot {
  display: flex;
  flex-shrink: 0;
  margin-left: auto;
}
:is(.sn-toolbar-tools, .sn-more) :deep(button:not(.bg-surface-gray-10)) {
  color: var(--ink-gray-7);
}
:is(.sn-toolbar, .sn-more) :deep(button:disabled) {
  opacity: 0.4;
}
:is(.sn-toolbar, .sn-more) :deep(button:not(:disabled, .bg-surface-gray-10):hover) {
  background: var(--sn-bar-hover);
}
:is(.sn-toolbar, .sn-more) :deep(button[data-state='open']),
:is(.sn-toolbar, .sn-more) :deep(button[aria-pressed='true']) {
  background: var(--sn-bar-on);
}
:is(.sn-toolbar, .sn-more) :deep(button:has(> .lucide-chevron-down)) {
  gap: 4px;
}
:is(.sn-toolbar, .sn-more) :deep(button > .lucide-chevron-down) {
  width: 14px;
  height: 14px;
}
:is(.sn-toolbar, .sn-more) :deep(button[aria-pressed='true']) {
  box-shadow: inset 0 0 0 1px var(--sn-bar-on-edge);
}
.sn-group {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.sn-out {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  visibility: hidden;
  pointer-events: none;
}
.sn-tools--readonly {
  opacity: 0.45;
  pointer-events: none;
}
.sn-vr {
  width: 1px;
  height: 20px;
  margin: 0 4px;
  background: var(--surface-gray-3);
  flex-shrink: 0;
}

.sn-menus-vr {
  margin: 0 2px;
}

:is(.sn-toolbar, .sn-more) :deep(.sn-font-family) {
  max-width: 88px;
}

.sn-font-size {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
.sn-font-size-field {
  width: 38px;
  flex-shrink: 0;
}
.sn-font-size :deep(input) {
  padding-inline: 2px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  -moz-appearance: textfield;
}
.sn-font-size :deep(input:hover) {
  background: var(--sn-bar-hover);
}
.sn-font-size :deep(input:focus) {
  box-shadow: inset 0 0 0 1px var(--outline-gray-4);
}
.sn-font-sizes {
  display: flex;
  flex-direction: column;
  min-width: 56px;
  padding: 4px;
}
.sn-font-size :deep(input::-webkit-outer-spin-button),
.sn-font-size :deep(input::-webkit-inner-spin-button) {
  -webkit-appearance: none;
  margin: 0;
}

.sn-borders {
  display: flex;
  flex-direction: column;
  width: 156px;
  padding: 2px;
}
.sn-borders-grid {
  display: grid;
  grid-template-columns: repeat(4, 28px);
  justify-content: space-between;
  gap: 2px;
}
.sn-borders-rule {
  margin: 6px 0;
  border-top: 1px solid var(--outline-gray-1);
}
.sn-borders-label {
  margin: 0 4px 6px;
  font-size: 12px;
  color: var(--ink-gray-5);
}
.sn-borders-colours {
  display: grid;
  grid-template-columns: repeat(4, 20px);
  justify-content: space-between;
  gap: 6px;
  padding: 0 4px 2px;
}
.sn-borders-dot {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 9999px;
  cursor: pointer;
  color: var(--ink-gray-6);
}
.sn-borders-dot.sel {
  box-shadow:
    0 0 0 2px var(--surface-base),
    0 0 0 3px var(--outline-gray-4);
}
.sn-borders-dot:focus-visible,
.sn-borders-custom:focus-within {
  outline: 2px solid var(--outline-gray-3);
  outline-offset: 2px;
}
.sn-borders-custom {
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
.sn-borders-custom input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.sn-borders-lines {
  display: flex;
  justify-content: space-between;
  gap: 2px;
}
.sn-borders-lines :deep(button) {
  width: 28px;
  padding: 0;
  justify-content: center;
}
.sn-borders-line {
  display: block;
  width: 16px;
  border-top: 1px solid var(--ink-gray-8);
}
.sn-borders-line--medium {
  border-top-width: 2px;
}
.sn-borders-line--thick {
  border-top-width: 3px;
}
.sn-borders-line--dashed {
  border-top-style: dashed;
}
.sn-borders-line--dotted {
  border-top-style: dotted;
}

.sn-swatch-btn {
  position: relative;
  height: 28px;
  border-radius: 8px;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border: 0;
  gap: 4px;
  transition: background-color 0.12s;
  background: transparent;
  padding: 0 8px;
  color: var(--ink-gray-7);
}
.sn-swatch-btn:hover {
  background: var(--sn-bar-hover);
}
.sn-swatch-btn.is-open {
  background: var(--sn-bar-on);
}
.sn-swatch {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
}
.sn-swatch-btn:focus-visible {
  outline: 2px solid var(--outline-gray-3);
  outline-offset: 0;
}
.sn-swatch-glyph {
  width: 14px;
  height: 14px;
  pointer-events: none;
}
.sn-swatch-underline {
  width: 16px;
  height: 3px;
  border-radius: 1px;
  pointer-events: none;
}
.sn-swatch-fill {
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
</style>
