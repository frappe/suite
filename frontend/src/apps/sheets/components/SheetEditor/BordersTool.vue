<template>
  <Popover :open="open" side="bottom" align="start" @update:open="setOpen">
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
    <template #default="{ close }">
      <div class="sn-borders" @keydown.esc="closeOnEscape($event, close)">
        <div class="sn-borders-grid">
          <Button
            v-for="preset in presets"
            :key="preset.key"
            variant="ghost"
            size="sm"
            :icon="preset.icon"
            :aria-label="preset.label"
            :tooltip="preset.label"
            @click="emit('apply', preset.key)"
          />
        </div>
        <div class="sn-borders-rule" />
        <div class="sn-borders-label">{{ __('Border colour') }}</div>
        <div class="sn-borders-colours">
          <Tooltip :text="__('Default border color')">
            <button
              type="button"
              class="sn-borders-dot sn-borders-auto"
              :class="{ sel: !colour }"
              :aria-label="__('Default border color')"
              :aria-pressed="!colour"
              @click="emit('update:color', '')"
            >
              <span class="lucide-slash size-3" aria-hidden="true" />
            </button>
          </Tooltip>
          <button
            v-for="c in COLOURS"
            :key="c"
            type="button"
            class="sn-borders-dot"
            :class="{ sel: c === colour }"
            :style="{ background: c }"
            :aria-label="__('Border colour {0}', [c])"
            :aria-pressed="c === colour"
            @click="emit('update:color', c)"
          />
          <ColorPicker
            :model-value="color"
            :title="__('Custom border colour')"
            fallback="#000000"
            @open="picking = true"
            @close="picking = false"
            @update:model-value="emit('update:color', $event)"
          >
            <template #trigger="{ toggle, open }">
              <Tooltip :text="__('Custom colour')">
                <button
                  type="button"
                  class="sn-borders-dot sn-borders-custom"
                  :class="{ sel: isCustom }"
                  :style="isCustom ? { background: color } : undefined"
                  :aria-label="__('Custom border colour')"
                  aria-haspopup="dialog"
                  :aria-expanded="open"
                  @click="toggle"
                >
                  <span v-if="!isCustom" class="lucide-plus size-3" aria-hidden="true" />
                </button>
              </Tooltip>
            </template>
          </ColorPicker>
        </div>
        <div class="sn-borders-rule" />
        <div class="sn-borders-label">{{ __('Line') }}</div>
        <div class="sn-borders-lines">
          <Button
            v-for="style in BORDER_STYLES"
            :key="style"
            :variant="style === lineStyle ? 'subtle' : 'ghost'"
            size="sm"
            :aria-label="styleLabels[style]"
            :aria-pressed="style === lineStyle"
            :tooltip="styleLabels[style]"
            @click="emit('update:lineStyle', style)"
          >
            <span class="sn-borders-line" :class="`sn-borders-line--${style}`" />
          </Button>
        </div>
      </div>
    </template>
  </Popover>
</template>

<script setup lang="ts">
import { Button, Popover, Tooltip } from 'frappe-ui'
import { computed, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { BORDER_STYLES, type BorderPreset, type BorderStyle } from '../../engine/borders'
import ColorPicker from './ColorPicker.vue'
import { borderPresets, borderStyleLabels } from './toolbar.config.js'

const props = defineProps<{
  color: string
  lineStyle: string
}>()
const emit = defineEmits<{
  apply: [preset: BorderPreset]
  'update:color': [value: string]
  'update:lineStyle': [value: BorderStyle]
}>()

const COLOURS = ['#000000', '#6b7280', '#dc2626', '#ea580c', '#16a34a', '#2563eb', '#7c3aed']
const presets = borderPresets()
const styleLabels = borderStyleLabels()
const colour = computed(() => props.color.toLowerCase())
const isCustom = computed(() => !!colour.value && !COLOURS.includes(colour.value))

const open = ref(false)
const picking = ref(false)
function setOpen(value: boolean) {
  if (!value && picking.value) return
  open.value = value
}

function closeOnEscape(event: KeyboardEvent, close: () => void) {
  if (!(event.target instanceof HTMLInputElement)) close()
}
</script>

<style scoped>
.sn-borders {
  display: flex;
  flex-direction: column;
  @apply w-42 p-2;
}
.sn-borders-grid {
  display: grid;
  grid-template-columns: repeat(4, 28px);
  justify-content: space-between;
  @apply gap-0.5;
}
.sn-borders-rule {
  @apply my-1.5 mx-0 border-t border-t-outline-gray-1;
}
.sn-borders-label {
  @apply text-xs mt-0 mx-1 mb-1.5;
  color: var(--ink-gray-5);
}
.sn-borders-colours {
  display: grid;
  grid-template-columns: repeat(5, 20px);
  justify-content: space-between;
  @apply gap-1.5 pt-0 px-1 pb-0.5;
}
.sn-borders-dot {
  @apply rounded-full;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  @apply size-5;
  border: 0;
  cursor: pointer;
  color: var(--ink-gray-6);
}
.sn-borders-dot.sel {
  box-shadow:
    0 0 0 2px var(--surface-base),
    0 0 0 3px var(--outline-gray-4);
}
:global(:root[data-theme='dark']) .sn-borders-dot {
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
:global(:root[data-theme='dark']) .sn-borders-dot.sel {
  box-shadow:
    inset 0 0 0 1px var(--outline-gray-3),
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
.sn-borders-auto {
  background: var(--surface-base);
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
.sn-borders-auto.sel {
  box-shadow:
    inset 0 0 0 1px var(--outline-gray-3),
    0 0 0 2px var(--surface-base),
    0 0 0 3px var(--outline-gray-4);
}
.sn-borders-lines {
  display: flex;
  justify-content: space-between;
  @apply gap-0.5;
}
.sn-borders-lines :deep(button) {
  @apply w-7;
  padding: 0;
  justify-content: center;
}
.sn-borders-line {
  display: block;
  @apply w-4;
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
</style>
