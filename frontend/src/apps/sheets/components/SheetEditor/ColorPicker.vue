<template>
  <Popover bare side="bottom" align="start" @open="refreshRecentColours">
    <template #trigger="{ setOpen, open }">
      <slot name="trigger" :toggle="() => setOpen(!open)" :open :color="modelValue">
        <Tooltip :text="title || __('Colour')">
          <button
            type="button"
            class="sn-cp-trigger"
            :class="{ open }"
            :aria-label="title || __('Colour')"
            aria-haspopup="dialog"
            :aria-expanded="open"
            @click="setOpen(!open)"
          >
            <span
              class="sn-cp-trigger-sw"
              :style="{ background: isHex(modelValue) ? modelValue : 'transparent' }"
            />
          </button>
        </Tooltip>
      </slot>
    </template>
    <template #default="{ close }">
      <div class="sn-cp-pop">
        <div class="sn-cp-grid">
          <button
            v-for="c in COLORS"
            :key="c"
            type="button"
            class="sn-cp-sw"
            :class="{ sel: eqHex(c, modelValue) }"
            :title="c"
            :aria-label="c"
            :aria-pressed="eqHex(c, modelValue)"
            :style="{ background: c }"
            @click="choose(c, close)"
          >
            <span
              v-if="eqHex(c, modelValue)"
              class="lucide-check sn-cp-check"
              :style="{ color: contrast(c) }"
              aria-hidden="true"
            />
          </button>
        </div>
        <div v-if="recentColours.length" class="sn-cp-recent">
          <span class="sn-cp-recent-label">{{ __('Recent') }}</span>
          <div class="sn-cp-grid">
            <button
              v-for="c in recentColours"
              :key="c"
              type="button"
              class="sn-cp-sw"
              :class="{ sel: eqHex(c, modelValue) }"
              :title="c"
              :aria-label="c"
              :aria-pressed="eqHex(c, modelValue)"
              :style="{ background: c }"
              @click="choose(c, close)"
            >
              <span
                v-if="eqHex(c, modelValue)"
                class="lucide-check sn-cp-check"
                :style="{ color: contrast(c) }"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        <div class="sn-cp-foot">
          <Tooltip v-if="allowDefault" :text="defaultLabel || __('Default')">
            <button
              type="button"
              class="sn-cp-iconbtn sn-cp-default"
              :class="{ sel: !isHex(modelValue) }"
              :aria-label="defaultLabel || __('Default')"
              :aria-pressed="!isHex(modelValue)"
              @click="choose(defaultValue, close)"
            >
              <span class="lucide-slash sn-cp-icon" aria-hidden="true" />
              <span>{{ defaultText || __('Default') }}</span>
            </button>
          </Tooltip>
          <span class="sn-cp-hash">#</span>
          <input
            class="sn-cp-hex"
            :aria-label="__('Hex colour')"
            :value="hexBody"
            maxlength="6"
            :placeholder="__('rrggbb')"
            spellcheck="false"
            @input="hexBody = norm($event.target.value)"
            @keydown.enter.prevent="commitHex(close)"
            @blur="commitHex(null)"
          />
          <Tooltip :text="__('Custom colour')">
            <label class="sn-cp-iconbtn">
              <span class="lucide-plus sn-cp-icon" aria-hidden="true" />
              <input
                type="color"
                :aria-label="__('Custom colour')"
                :value="nativeValue()"
                @input="choose($event.target.value, null, false)"
                @change="rememberColour($event.target.value)"
              />
            </label>
          </Tooltip>
        </div>
      </div>
    </template>
  </Popover>
</template>

<script setup>
import { Popover, Tooltip } from 'frappe-ui'
import { ref, watch } from 'vue'

import { cssColor } from '../../canvas/constants'
import { cssColourToHex } from '../../utils/css-hex'
import { recentColours, refreshRecentColours, rememberColour } from './recentColours'

const PALETTE = {
  gray: [
    '#ffffff',
    '#f3f4f6',
    '#e5e7eb',
    '#d1d5db',
    '#9ca3af',
    '#6b7280',
    '#4b5563',
    '#1f2937',
    '#000000',
  ],
  red: [
    '#fee2e2',
    '#fecaca',
    '#fca5a5',
    '#f87171',
    '#ef4444',
    '#dc2626',
    '#b91c1c',
    '#991b1b',
    '#7f1d1d',
  ],
  orange: [
    '#ffedd5',
    '#fed7aa',
    '#fdba74',
    '#fb923c',
    '#f97316',
    '#ea580c',
    '#c2410c',
    '#9a3412',
    '#7c2d12',
  ],
  yellow: [
    '#fef9c3',
    '#fef08a',
    '#fde047',
    '#facc15',
    '#eab308',
    '#ca8a04',
    '#a16207',
    '#854d0e',
    '#713f12',
  ],
  green: [
    '#dcfce7',
    '#bbf7d0',
    '#86efac',
    '#4ade80',
    '#22c55e',
    '#16a34a',
    '#15803d',
    '#166534',
    '#14532d',
  ],
  teal: [
    '#ccfbf1',
    '#99f6e4',
    '#5eead4',
    '#2dd4bf',
    '#14b8a6',
    '#0d9488',
    '#0f766e',
    '#115e59',
    '#134e4a',
  ],
  blue: [
    '#dbeafe',
    '#bfdbfe',
    '#93c5fd',
    '#60a5fa',
    '#3b82f6',
    '#2563eb',
    '#1d4ed8',
    '#1e40af',
    '#1e3a8a',
  ],
  purple: [
    '#f3e8ff',
    '#e9d5ff',
    '#d8b4fe',
    '#c084fc',
    '#a855f7',
    '#9333ea',
    '#7e22ce',
    '#6b21a8',
    '#581c87',
  ],
  pink: [
    '#fce7f3',
    '#fbcfe8',
    '#f9a8d4',
    '#f472b6',
    '#ec4899',
    '#db2777',
    '#be185d',
    '#9d174d',
    '#831843',
  ],
}
const COLORS = Object.values(PALETTE).flat()

const props = defineProps({
  modelValue: { type: String, default: '' },
  allowDefault: { type: Boolean, default: false },
  defaultValue: { type: String, default: '' },
  defaultLabel: { type: String, default: '' },
  defaultText: { type: String, default: '' },
  title: { type: String, default: '' },
  fallback: { type: String, default: '#000000' },
})
const emit = defineEmits(['update:modelValue', 'done'])

const isHex = (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)
const eqHex = (a, b) => isHex(a) && isHex(b) && a.toLowerCase() === b.toLowerCase()
const norm = (s) => s.replace(/[^0-9a-fA-F]/g, '').slice(0, 6)

const nativeValue = () =>
  isHex(props.modelValue)
    ? props.modelValue
    : (cssColourToHex(cssColor(props.fallback, '')) ?? '#000000')

const hexBody = ref(isHex(props.modelValue) ? props.modelValue.slice(1) : '')
watch(
  () => props.modelValue,
  (v) => {
    hexBody.value = isHex(v) ? v.slice(1) : ''
  },
)

function choose(v, close, remember = true) {
  if (remember) rememberColour(v)
  emit('update:modelValue', v)
  if (!close) return
  close()
  emit('done')
}

function commitHex(close) {
  const h = hexBody.value
  if (h.length !== 3 && h.length !== 6) return
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h
  const v = '#' + full.toLowerCase()
  choose(v, close, Boolean(close) || !eqHex(v, props.modelValue))
}

function contrast(hex) {
  if (!isHex(hex)) return '#1F2937'
  const n = parseInt(hex.slice(1), 16)
  const r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#1F2937' : '#FFFFFF'
}
</script>

<style scoped>
.sn-cp-trigger {
  @apply rounded-3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--outline-gray-2);
  background: var(--surface-base);
  cursor: pointer;
  padding: 0;
}
.sn-cp-trigger:hover,
.sn-cp-trigger.open {
  background: var(--surface-gray-2);
}
.sn-cp-trigger-sw {
  @apply rounded-1;
  width: 16px;
  height: 16px;
  border: 1px solid var(--outline-gray-2);
}

.sn-cp-pop {
  @apply rounded-5 shadow-2xl;
  padding: 12px;
  width: 252px;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-elevation-2);
}

.sn-cp-grid {
  display: grid;
  grid-template-columns: repeat(9, 20px);
  gap: 6px;
  justify-content: space-between;
}
.sn-cp-sw {
  @apply rounded-full;
  width: 20px;
  height: 20px;
  border: 1px solid var(--outline-gray-3);
  cursor: pointer;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.1s;
}
.sn-cp-sw:hover {
  transform: scale(1.18);
}
.sn-cp-sw.sel {
  box-shadow:
    0 0 0 2px var(--surface-base),
    0 0 0 3.5px var(--outline-gray-5);
}
.sn-cp-check {
  width: 11px;
  height: 11px;
}

.sn-cp-recent {
  margin-top: 12px;
}
.sn-cp-recent-label {
  @apply text-xs;
  display: block;
  margin-bottom: 6px;
  color: var(--ink-gray-5);
}
.sn-cp-recent .sn-cp-grid {
  justify-content: start;
}

.sn-cp-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
}
.sn-cp-hash {
  @apply text-sm;
  color: var(--ink-gray-5);
  margin-left: 2px;
}
.sn-cp-hex {
  @apply text-sm rounded-4;
  flex: 1;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  text-transform: uppercase;
  border: 1px solid var(--outline-gray-2);
  color: var(--ink-gray-9);
  background: var(--surface-base);
  outline: none;
}
.sn-cp-hex:focus {
  border-color: var(--outline-gray-4);
}
.sn-cp-iconbtn {
  @apply rounded-4;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--outline-gray-2);
  cursor: pointer;
  color: var(--ink-gray-7);
  background: var(--surface-base);
  flex-shrink: 0;
}
.sn-cp-iconbtn:hover {
  background: var(--surface-gray-2);
}
.sn-cp-default {
  @apply text-sm;
  width: auto;
  gap: 4px;
  padding: 0 8px;
}
.sn-cp-iconbtn.sel {
  border-color: var(--outline-gray-4);
  color: var(--ink-gray-9);
}
.sn-cp-icon {
  width: 15px;
  height: 15px;
  pointer-events: none;
}
.sn-cp-iconbtn input[type='color'] {
  position: absolute;
  inset: 0;
  opacity: 0;
  width: 100%;
  height: 100%;
  cursor: pointer;
}
</style>
