<template>
  <div class="sn-toolbar">
    <template v-if="$slots.menus">
      <slot name="menus" />
      <div class="sn-vr sn-menus-vr" />
    </template>
    <div class="sn-toolbar-tools">
      <div class="sn-group" :class="tools" :aria-disabled="readOnly || undefined">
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
          class="sn-phone-hide"
          :aria-label="__('Redo')"
          variant="ghost"
          size="sm"
          icon="lucide-redo-2"
          :tooltip="__('Redo (Ctrl+Y)')"
          :disabled="!canRedo"
          @click="emit('redo')"
        />
        <Button
          class="sn-phone-hide"
          :aria-label="__('Format painter')"
          :aria-pressed="isPaintingFormat"
          :variant="isPaintingFormat ? 'subtle' : 'ghost'"
          size="sm"
          icon="lucide-paint-roller"
          :tooltip="__('Format painter')"
          @click="emit('toggle-format-painter')"
        />
      </div>

      <div class="sn-vr" />

      <div class="sn-tools-scroll">
        <div class="sn-group sn-number" :class="tools" :aria-disabled="readOnly || undefined">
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
        </div>

        <div class="sn-vr sn-number" />

        <div class="sn-group" :class="tools" :aria-disabled="readOnly || undefined">
          <Dropdown :options="fontFamilyDropdownOptions">
            <template #default="{ open }">
              <Button
                class="sn-phone-hide sn-font-family"
                :variant="open ? 'subtle' : 'ghost'"
                size="sm"
                icon-right="lucide-chevron-down"
                :aria-label="__('Font: {0}', [fontFamilyLabel])"
                :tooltip="__('Font')"
              >
                <span class="sn-font-names">
                  <span
                    v-for="font in fontFamilyDropdownOptions"
                    :key="font.label"
                    :class="font.label !== fontFamilyLabel && 'invisible'"
                    :aria-hidden="font.label !== fontFamilyLabel"
                    >{{ font.label }}</span
                  >
                </span>
              </Button>
            </template>
          </Dropdown>
          <div class="sn-font-size">
            <Button
              class="sn-phone-hide"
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
              class="sn-phone-hide"
              :aria-label="__('Increase font size')"
              variant="ghost"
              size="sm"
              icon="lucide-plus"
              :tooltip="__('Increase font size')"
              :disabled="fontSize >= FONT_MAX"
              @click="emit('adjust-font-size', 1)"
            />
          </div>
        </div>

        <div class="sn-vr" />

        <div class="sn-group" :class="tools" :aria-disabled="readOnly || undefined">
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
            :aria-label="__('Strikethrough')"
            :variant="activeFormat.strikethrough ? 'subtle' : 'ghost'"
            :aria-pressed="!!activeFormat.strikethrough"
            size="sm"
            icon="lucide-strikethrough"
            :tooltip="__('Strikethrough (Ctrl+Shift+X)')"
            @click="emit('toggle-format', 'strikethrough')"
          />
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
          <ColorPicker
            :model-value="borderColor"
            allow-default
            default-value="#000000"
            :default-label="__('Black')"
            :title="__('Border colour')"
            @update:model-value="emit('update:borderColor', $event)"
          >
            <template #trigger="{ toggle, open }">
              <Tooltip :text="__('Border colour')">
                <button
                  type="button"
                  class="sn-swatch-btn"
                  :class="{ 'is-open': open }"
                  :aria-label="__('Border colour')"
                  @click="toggle()"
                >
                  <span class="sn-swatch">
                    <span class="lucide-square sn-swatch-glyph" aria-hidden="true" />
                    <span class="sn-swatch-underline" :style="{ background: borderColor }"></span>
                  </span>
                  <span class="lucide-chevron-down size-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
            </template>
          </ColorPicker>
        </div>

        <div class="sn-vr sn-layout" />
        <div class="sn-group sn-layout" :class="tools" :aria-disabled="readOnly || undefined">
          <Dropdown :options="borderDropdownOptions">
            <template #default="{ open }">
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
          </Dropdown>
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
        </div>

        <div class="sn-vr sn-insert" />
        <div class="sn-group sn-insert">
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
        </div>

        <div class="sn-vr sn-data" />
        <div class="sn-group sn-data" :class="tools" :aria-disabled="readOnly || undefined">
          <Button
            :aria-label="__('Sort')"
            variant="ghost"
            size="sm"
            icon="lucide-arrow-down-wide-narrow"
            :tooltip="__('Sort and filter this column (Alt+↓)')"
            @click="emit('sort')"
          />
          <Button
            :aria-label="__('Filter')"
            :aria-pressed="showSortFilter"
            :variant="showSortFilter ? 'subtle' : 'ghost'"
            size="sm"
            icon="lucide-funnel"
            :tooltip="__('Filter')"
            @click="emit('update:showSortFilter', !showSortFilter)"
          />
        </div>
      </div>

      <div class="sn-group sn-format-group" :class="tools" :aria-disabled="readOnly || undefined">
        <Dropdown :options="formatMenuOptions" align="end">
          <template #default="{ open }">
            <Button
              class="sn-format-btn"
              :variant="open ? 'subtle' : 'outline'"
              size="sm"
              icon-left="lucide-sliders-horizontal"
              :label="__('Format')"
              :aria-label="__('Format')"
            />
          </template>
        </Dropdown>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  Button,
  Dropdown,
  ItemListRow,
  Popover,
  TextInput,
  Tooltip,
  type DropdownOptions,
} from 'frappe-ui'
import { computed, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { DEFAULT_FONT_SIZE } from '../../canvas/constants.js'
import ColorPicker from './ColorPicker.vue'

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
  borderDropdownOptions: DropdownOptions
  borderColor: string
  formatMenuOptions: DropdownOptions
  fontFamilyDropdownOptions: { label: string; selected?: boolean; onClick: () => void }[]
  fontFamilyLabel: string
  openComments?: (() => void) | null
}>()
const emit = defineEmits<{
  'number-format': [type: 'percentage']
  'adjust-decimals': [delta: number]
  'adjust-font-size': [delta: number]
  'set-font-size': [px: number]
  'toggle-format': [key: 'bold' | 'italic' | 'strikethrough']
  'set-color': [key: 'color' | 'backgroundColor', value: string]
  'update:borderColor': [value: string]
  undo: []
  redo: []
  'toggle-format-painter': []
  'update:showSortFilter': [on: boolean]
  merge: []
  sort: []
  'insert-link': []
  'insert-chart': []
}>()

const tools = computed(() => ({ 'sn-tools--readonly': props.readOnly }))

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
  container: sn-toolbar / inline-size;
  display: flex;
  flex: 1;
  align-items: center;
  gap: 2px;
  min-width: 0;
  height: 100%;
}
.sn-tools-scroll {
  display: flex;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
  height: 100%;
  padding-top: 4px;
  overflow-x: auto;
  overflow-y: hidden;
}
.sn-tools-scroll > .sn-vr {
  margin-top: 4px;
}
@supports selector(::-webkit-scrollbar) {
  .sn-tools-scroll {
    scrollbar-width: auto;
  }
}
@supports not selector(::-webkit-scrollbar) {
  .sn-tools-scroll {
    scrollbar-width: none;
  }
}
.sn-tools-scroll::-webkit-scrollbar {
  height: 4px;
}
.sn-tools-scroll::-webkit-scrollbar-button {
  display: none;
}
.sn-tools-scroll::-webkit-scrollbar-thumb {
  border-radius: 2px;
  background: var(--surface-gray-4);
}
.sn-toolbar-tools :deep(button:not(.bg-surface-gray-10)) {
  color: var(--ink-gray-7);
}
.sn-toolbar :deep(button:disabled) {
  opacity: 0.4;
}
.sn-toolbar :deep(button:not(:disabled, .bg-surface-gray-10):hover) {
  background: var(--sn-bar-hover);
}
.sn-toolbar :deep(button[data-state='open']),
.sn-toolbar :deep(button[aria-pressed='true']) {
  background: var(--sn-bar-on);
}
.sn-toolbar :deep(button:has(> .lucide-chevron-down)) {
  gap: 4px;
}
.sn-toolbar :deep(button > .lucide-chevron-down) {
  width: 14px;
  height: 14px;
}
.sn-toolbar :deep(button[aria-pressed='true']) {
  box-shadow: inset 0 0 0 1px var(--sn-bar-on-edge);
}
.sn-group {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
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

.sn-format-group {
  display: none;
  margin-left: auto;
}
@container sn-toolbar (max-width: 1130px) {
  .sn-layout,
  .sn-insert {
    display: none;
  }
  .sn-format-group {
    display: flex;
  }
}
@container sn-toolbar (max-width: 928px) {
  .sn-number {
    display: none;
  }
}
@container sn-toolbar (max-width: 716px) {
  .sn-data {
    display: none;
  }
}
@container sn-toolbar (max-width: 647px) {
  .sn-toolbar :deep(.sn-font-family) {
    display: none;
  }
}
@container sn-toolbar (max-width: 620px) {
  .sn-toolbar :deep(.sn-phone-hide) {
    display: none;
  }
  .sn-toolbar :deep(.sn-format-btn .truncate) {
    display: none;
  }
  .sn-tools-scroll {
    scrollbar-width: none;
  }
  .sn-tools-scroll::-webkit-scrollbar {
    display: none;
  }
}

.sn-font-names {
  display: grid;
  justify-items: start;
}
.sn-font-names > * {
  grid-area: 1 / 1;
  white-space: nowrap;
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
.sn-toolbar :deep(.sn-format-btn) {
  margin-left: 4px;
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
