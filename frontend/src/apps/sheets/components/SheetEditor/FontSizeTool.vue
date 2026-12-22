<template>
  <div ref="tool" class="sn-font-size">
    <Button
      :aria-label="__('Decrease font size')"
      variant="ghost"
      size="sm"
      icon="lucide-minus"
      :tooltip="__('Decrease font size')"
      :disabled="pt <= FONT_MIN"
      @click="emit('adjust', -1)"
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
              :model-value="typedSize ?? pt"
              :min="FONT_MIN"
              step="0.5"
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
      <div
        class="sn-font-sizes"
        role="group"
        :aria-label="__('Font size')"
        @vue:unmounted="leaveField"
      >
        <ItemListRow
          v-for="n in FONT_SIZES"
          :key="n"
          as="button"
          type="button"
          class="text-center tabular-nums"
          :selected="marked && n === pt"
          :active="n === hoveredSize"
          :aria-current="(marked && n === pt) || undefined"
          @mouseenter="hoveredSize = n"
          @mouseleave="hoveredSize = null"
          @mousedown.prevent
          @click="pickSize(n)"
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
      :disabled="pt >= FONT_MAX"
      @click="emit('adjust', 1)"
    />
  </div>
</template>

<script setup lang="ts">
import { Button, ItemListRow, Popover, TextInput, Tooltip } from 'frappe-ui'
import { computed, ref } from 'vue'

import { translate as __ } from '@/platform/translation'

import { ptToPx, pxToPt } from '../../utils/font-points.js'

const props = withDefaults(
  defineProps<{
    size: number
    marked?: boolean
  }>(),
  { marked: true },
)
const emit = defineEmits<{
  adjust: [delta: number]
  set: [px: number]
}>()

const FONT_MIN = 6
const FONT_MAX = 54
const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 18, 24, 36, 48]
const pt = computed(() => pxToPt(props.size))
const sizesOpen = ref(false)
const hoveredSize = ref<number | null>(null)
const typedSize = ref<string | null>(null)
const tool = ref<HTMLElement | null>(null)
let picked = false

function setSize(n: number) {
  typedSize.value = null
  sizesOpen.value = false
  if (n !== pt.value) emit('set', ptToPx(n))
}
function pickSize(n: number) {
  picked = true
  setSize(n)
}
function leaveField() {
  if (!picked) return
  picked = false
  setTimeout(() => tool.value?.querySelector('input')?.blur())
}
function applyTypedSize() {
  sizesOpen.value = false
  if (typedSize.value === null) return
  const n = Math.round(parseFloat(typedSize.value) * 2) / 2
  if (Number.isFinite(n)) setSize(Math.max(FONT_MIN, Math.min(FONT_MAX, n)))
  else setSize(pt.value)
}
</script>

<style scoped>
.sn-font-size {
  display: flex;
  align-items: center;
  @apply gap-0.5;
  flex-shrink: 0;
}
.sn-font-size-field {
  @apply w-9.5;
  flex-shrink: 0;
}
.sn-font-size :deep(input) {
  @apply px-0.5;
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
  @apply min-w-14 p-1;
}
.sn-font-size :deep(input::-webkit-outer-spin-button),
.sn-font-size :deep(input::-webkit-inner-spin-button) {
  -webkit-appearance: none;
  margin: 0;
}
</style>
