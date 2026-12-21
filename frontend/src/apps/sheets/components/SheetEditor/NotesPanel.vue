<template>
  <FloatingPanel as="aside" kind="side" class="sn-notes-panel" @click.stop>
    <header class="sn-notes-header">
      <div class="sn-notes-title">
        {{ __('Notes') }}
        <span v-if="count" class="sn-notes-count">· {{ count }}</span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        icon="lucide-x"
        :aria-label="__('Close notes')"
        @click="emit('close')"
      />
    </header>
    <div class="sn-notes-toolbar">
      <Button
        size="sm"
        variant="subtle"
        icon-left="lucide-plus"
        :label="__('Add note to {0}', [String(activeCell)])"
        @click="emit('add')"
      />
    </div>
    <div v-if="!count" class="sn-notes-empty">
      <div class="sn-notes-empty-title">{{ __('No notes yet.') }}</div>
      <div class="sn-notes-empty-hint">
        {{ __('Select a cell and press') }} <KeyboardShortcut combo="Shift+F2" />{{
          __(', or use the button above. Notes appear here once added.')
        }}
      </div>
    </div>
    <div v-else class="sn-notes-list">
      <div v-for="g in groups" :key="g.sheet" class="sn-notes-group">
        <div class="sn-notes-group-h">{{ g.sheet }}</div>
        <div
          v-for="n in g.items"
          :key="g.sheet + ':' + n.id"
          class="sn-notes-row"
          :class="{ 'sn-notes-row-active': n.sheet === currentSheet && n.id === activeCell }"
          @click="emit('jump', n)"
        >
          <div class="sn-notes-row-ref">{{ n.id }}</div>
          <div class="sn-notes-row-text">{{ n.text }}</div>
        </div>
      </div>
    </div>
  </FloatingPanel>
</template>

<script setup lang="ts">
import { Button, KeyboardShortcut } from 'frappe-ui'

import FloatingPanel from './FloatingPanel.vue'

type Note = { sheet: string; id: string; text: string; resolved: boolean }

defineProps<{
  groups: { sheet: string; items: Note[] }[]
  count: number
  activeCell: string
  currentSheet: string
}>()
const emit = defineEmits<{ close: []; add: []; jump: [note: Note] }>()
</script>

<style scoped>
.sn-notes-panel {
  width: 300px;
  display: flex;
  flex-direction: column;
  animation: sn-notes-slide-in 160ms cubic-bezier(0.2, 0.8, 0.25, 1);
}
@keyframes sn-notes-slide-in {
  from {
    transform: translateX(16px);
    opacity: 0;
  }
  to {
    transform: translateX(0);
    opacity: 1;
  }
}
.sn-notes-header {
  @apply px-3 py-2.5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--outline-gray-2);
}
.sn-notes-title {
  @apply text-sm gap-1.5;
  font-weight: 600;
  color: var(--ink-gray-8);
  display: flex;
  align-items: center;
}
.sn-notes-count {
  @apply text-xs;
  font-weight: 400;
  color: var(--ink-gray-5);
}
.sn-notes-toolbar {
  @apply px-3 py-2;
  border-bottom: 1px solid var(--outline-gray-2);
}
.sn-notes-empty {
  @apply px-4 py-6;
  text-align: center;
  color: var(--ink-gray-5);
}
.sn-notes-empty-title {
  @apply text-sm mb-1.5;
  font-weight: 500;
  color: var(--ink-gray-7);
}
.sn-notes-empty-hint {
  @apply text-xs;
  line-height: 1.5;
}
.sn-notes-list {
  @apply pb-3 pt-1;
  flex: 1;
  overflow-y: auto;
}
.sn-notes-group {
  @apply py-1;
}
.sn-notes-group-h {
  @apply text-2xs px-4 pb-1 pt-2;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--ink-gray-5);
  text-transform: uppercase;
}
.sn-notes-row {
  @apply rounded-3 px-3 py-2;
  margin: 1px 6px;
  cursor: pointer;
  transition: background-color 0.12s;
}
.sn-notes-row:hover {
  background: var(--surface-gray-2);
}
.sn-notes-row-active {
  background: var(--surface-gray-2);
  box-shadow: inset 2px 0 0 var(--ink-gray-7);
}
.sn-notes-row-ref {
  @apply text-xs;
  font-weight: 600;
  color: var(--ink-gray-8);
  font-variant-numeric: tabular-nums;
}
.sn-notes-row-text {
  @apply text-xs mt-0.5;
  color: var(--ink-gray-6);
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
</style>
