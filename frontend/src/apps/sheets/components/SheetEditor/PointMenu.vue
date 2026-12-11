<template>
  <div ref="host" class="sn-ctx-menu" :style="position">
    <Dropdown
      v-if="host"
      v-model:open="open"
      :options="options"
      :portal-to="host"
      :side="side"
      :offset="0"
    >
      <span class="sn-ctx-anchor" aria-hidden="true" />
      <template v-if="$slots['group-label']" #group-label="slotProps">
        <slot name="group-label" v-bind="slotProps" />
      </template>
    </Dropdown>
  </div>
</template>

<script setup lang="ts">
import { Dropdown, type DropdownOptions } from 'frappe-ui'
import { ref, useTemplateRef, watch } from 'vue'

defineProps<{
  position: { left: string; top?: string; bottom?: string }
  options: DropdownOptions
  side?: 'top' | 'bottom'
}>()
const emit = defineEmits<{ close: [] }>()

const host = useTemplateRef<HTMLElement>('host')
const open = ref(true)
watch(open, (isOpen) => {
  if (!isOpen) emit('close')
})
</script>

<style scoped>
.sn-ctx-menu {
  position: fixed;
  z-index: 9000;
  width: 0;
  height: 0;
}
.sn-ctx-anchor {
  display: block;
  width: 1px;
  height: 1px;
  pointer-events: none;
}
.sn-ctx-menu :deep([data-slot='content']) {
  max-height: var(--reka-dropdown-menu-content-available-height);
  overflow-y: auto;
}
.sn-ctx-menu :deep([data-slot='group-label']) {
  height: auto;
  padding-top: 4px;
  padding-bottom: 4px;
}
.sn-ctx-menu :deep(.sn-tab-dot) {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  border-radius: 9999px;
  border: 1px solid var(--outline-gray-2);
}
</style>

<style>
body:has(.sn-ctx-menu) {
  pointer-events: auto !important;
}
</style>
