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
          v-bind="CELL_EDIT_ON"
          @mousedown.prevent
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
              :tooltip="__('Font: {0}', [fontFamilyLabel])"
            >
              <span class="sn-font-label">
                <span
                  v-for="name in fontFamilyNames"
                  :key="name"
                  class="sn-font-sizer"
                  aria-hidden="true"
                  >{{ name }}</span
                >
                <span class="sn-font-name truncate">{{ fontFamilyLabel }}</span>
              </span>
            </Button>
          </template>
        </Dropdown>
      </template>

      <FontSizeTool
        v-else-if="name === 'size'"
        :size="fontSize"
        :marked="!fontSizeMixed"
        @adjust="emit('adjust-font-size', $event)"
        @set="emit('set-font-size', $event)"
      />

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
          :default-label="__('Default fill')"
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
        <BordersTool
          :color="borderColor"
          :line-style="borderStyle"
          @apply="emit('apply-border', $event)"
          @update:color="emit('update:borderColor', $event)"
          @update:line-style="emit('update:borderStyle', $event)"
        />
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
        :class="[{ 'sn-out': i >= fit }, groupState(name).class]"
        :data-tool-group="name"
        v-bind="cellEditMark(CELL_EDIT_GROUPS.has(name))"
        :aria-hidden="i >= fit || undefined"
        :aria-disabled="groupState(name).disabled"
        @mousedown="keepCellEdit"
      >
        <div v-if="i > 0" class="sn-vr" />
        <ReuseGroup :name="name" />
      </div>
      <div v-if="fit < GROUPS.length" class="sn-more-slot">
        <Popover side="bottom" align="end" :auto-focus="moreTakesFocus">
          <template #trigger="{ open }">
            <Button
              :aria-label="__('More tools')"
              :variant="open ? 'subtle' : 'ghost'"
              size="sm"
              icon="lucide-chevrons-right"
              :tooltip="__('More tools')"
              v-bind="CELL_EDIT_ON"
              @mousedown.prevent="noteMoreFocus"
              @keydown="moreTakesFocus = true"
            />
          </template>
          <template #default="{ close }">
            <div class="sn-more" @keydown.esc="closeOnEscape($event, close)">
              <div
                v-for="name in GROUPS.slice(fit)"
                :key="name"
                class="sn-group sn-more-row"
                :class="groupState(name).class"
                :data-tool-group="name"
                v-bind="cellEditMark(CELL_EDIT_GROUPS.has(name))"
                :aria-disabled="groupState(name).disabled"
                @mousedown="keepCellEdit"
              >
                <ReuseGroup :name="name" />
              </div>
            </div>
          </template>
        </Popover>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate, useEventListener } from '@vueuse/core'
import { Button, Dropdown, Popover, Tooltip, type DropdownOptions } from 'frappe-ui'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'

import { DEFAULT_FONT_SIZE } from '../../canvas/constants.js'
import type { BorderPreset, BorderStyle } from '../../engine/borders'
import { isTextField } from '../../utils/text-field'
import BordersTool from './BordersTool.vue'
import { cellEditMark, cellEditPlace } from './cellEditTools'
import ColorPicker from './ColorPicker.vue'
import FontSizeTool from './FontSizeTool.vue'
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
  fontFamilyNames: string[]
  fontSizeMixed?: boolean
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
  'update:borderStyle': [value: BorderStyle]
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

const CELL_EDIT_GROUPS: ReadonlySet<ToolGroup> = new Set([
  'number',
  'font',
  'size',
  'text',
  'colour',
  'cells',
])
const CELL_EDIT_ON = cellEditMark(true)
const moreTakesFocus = ref(true)

function noteMoreFocus() {
  moreTakesFocus.value = !isTextField(document.activeElement)
}

function keepCellEdit(event: MouseEvent) {
  const el = event.target
  if (el instanceof Element && cellEditPlace(el, false) && !isTextField(el)) event.preventDefault()
}

function groupState(name: ToolGroup) {
  const inert = props.readOnly && name !== 'insert'
  return { class: { 'sn-tools--readonly': inert }, disabled: inert || undefined }
}

const TOOLTIP_TRIGGER_AWAY = '[data-grace-area-trigger]:not(:hover)'
let lastInput: 'pointer' | 'keyboard' = 'pointer'
useEventListener(document, 'pointerdown', () => (lastInput = 'pointer'), { capture: true })
useEventListener(document, 'keydown', () => (lastInput = 'keyboard'), { capture: true })
useEventListener(document, 'focus', keepTooltipShut, { capture: true })
function keepTooltipShut(event: FocusEvent) {
  const el = event.target
  if (lastInput !== 'pointer' || !(el instanceof Element)) return
  if (el.matches(TOOLTIP_TRIGGER_AWAY) && el.closest('.sn-toolbar, .sn-more')) {
    event.stopPropagation()
  }
}
const MORE_WIDTH = 28
const GAP = 2
const toolsEl = useTemplateRef<HTMLElement>('toolsRef')
const groupEls: (HTMLElement | null)[] = []
const fit = ref<number>(GROUPS.length)
function closeOnEscape(event: KeyboardEvent, close: () => void) {
  if (!(event.target instanceof HTMLInputElement)) close()
}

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

const fontSize = computed(() => props.activeFormat.fontSize || DEFAULT_FONT_SIZE)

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
  @apply gap-0.5;
  @apply h-9;
  @apply py-0 px-2;
  background: var(--sn-bar-bg);
  border-bottom: 1px solid var(--sn-bar-line);
  flex-shrink: 0;
}
.sn-toolbar-tools {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  @apply gap-0.5;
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
  @apply gap-0.5;
  @apply p-0.5;
}
.sn-more-row + .sn-more-row {
  @apply pt-0.5;
  @apply border-t border-t-outline-gray-1;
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
  @apply gap-1;
}
:is(.sn-toolbar, .sn-more) :deep(button > .lucide-chevron-down) {
  @apply w-3.5;
  @apply h-3.5;
}
:is(.sn-toolbar, .sn-more) :deep(button[aria-pressed='true']) {
  box-shadow: inset 0 0 0 1px var(--sn-bar-on-edge);
}
.sn-group {
  display: flex;
  align-items: center;
  @apply gap-0.5;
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
  @apply w-px;
  @apply h-5;
  @apply my-0 mx-1;
  background: var(--outline-gray-2);
  flex-shrink: 0;
}

.sn-menus-vr {
  @apply my-0 mx-2.5;
}

:is(.sn-toolbar, .sn-more) :deep(.sn-font-family) {
  @apply max-w-22;
}
.sn-font-label {
  position: relative;
  display: grid;
  min-width: 0;
  text-align: left;
}
.sn-font-sizer {
  grid-area: 1 / 1;
  visibility: hidden;
}
.sn-font-name {
  position: absolute;
  inset: 0;
}

.sn-swatch-btn {
  @apply rounded-4;
  position: relative;
  @apply h-7;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border: 0;
  @apply gap-1;
  transition: background-color 0.12s;
  background: transparent;
  @apply py-0 px-2;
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
  @apply gap-px;
}
.sn-swatch-btn:focus-visible {
  outline: 2px solid var(--outline-gray-3);
  outline-offset: 0;
}
.sn-swatch-glyph {
  @apply w-3.5;
  @apply h-3.5;
  pointer-events: none;
}
.sn-swatch-underline {
  @apply rounded-none;
  @apply w-4;
  height: 3px;
  pointer-events: none;
}
.sn-swatch-fill {
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
</style>
