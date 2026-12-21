<template>
  <Popover
    :open="true"
    trigger="manual"
    side="right"
    align="start"
    :offset="6"
    :auto-focus="false"
    :dismissible="false"
  >
    <template #trigger>
      <span class="sn-note-anchor" :style="anchorStyle" aria-hidden="true" />
    </template>
    <div ref="panel" class="sn-comment-panel" @keydown.esc.stop.prevent="emit('close')">
      <div class="sn-comment-header">
        <span class="sn-comment-title">
          {{ __('Note') }}
          <Badge
            v-if="resolved"
            theme="green"
            size="sm"
            class="ml-1.5 normal-case tracking-normal"
            :label="__('Resolved')"
          />
        </span>
        <div class="sn-comment-hactions">
          <Button
            v-if="thread.length"
            variant="ghost"
            size="sm"
            :icon="resolved ? 'lucide-rotate-ccw' : 'lucide-check'"
            :tooltip="resolved ? __('Reopen') : __('Mark resolved')"
            :aria-label="resolved ? __('Reopen') : __('Mark resolved')"
            @click="emit('resolve')"
          />
          <Button
            variant="ghost"
            size="sm"
            icon="lucide-x"
            :aria-label="__('Close note')"
            @click="emit('close')"
          />
        </div>
      </div>

      <div v-if="thread.length" class="sn-comment-thread">
        <div v-for="(r, i) in thread" :key="`${r.ts}-${r.author}`" class="sn-comment-reply">
          <div class="sn-comment-reply-head">
            <span class="sn-comment-author">{{ r.name || __('Someone') }}</span>
            <span class="sn-comment-time">{{ time(r.ts) }}</span>
            <Button
              v-if="r.author && r.author === userId"
              :aria-label="__('Delete reply')"
              variant="ghost"
              size="sm"
              icon="lucide-trash-2"
              :tooltip="__('Delete')"
              class="sn-comment-del"
              @click="emit('delete-reply', i)"
            />
          </div>
          <div class="sn-comment-text">{{ r.text }}</div>
        </div>
      </div>

      <Textarea
        ref="box"
        :model-value="draft"
        :rows="3"
        :aria-label="thread.length ? __('Reply') : __('Note')"
        :placeholder="thread.length ? __('Reply…') : __('Add a note…')"
        @update:model-value="emit('update:draft', $event)"
        @keydown.enter.exact.prevent="emit('reply')"
      />
      <div class="sn-comment-actions">
        <Button size="sm" variant="solid" :disabled="!draft.trim()" @click="emit('reply')">
          {{ thread.length ? __('Reply') : __('Add note') }}
        </Button>
        <Button
          v-if="thread.length"
          size="sm"
          variant="ghost"
          theme="red"
          @click="emit('delete-all')"
          >{{ __('Delete all') }}</Button
        >
      </div>
    </div>
  </Popover>
</template>

<script setup lang="ts">
import { Badge, Button, Popover, Textarea } from 'frappe-ui'
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

interface Reply {
  author?: string
  name?: string
  text: string
  ts?: number
}

const props = defineProps<{
  cell: { left: number; top: number; width: number; height: number }
  thread: Reply[]
  resolved: boolean
  draft: string
  userId: string | null | undefined
}>()
const emit = defineEmits<{
  'update:draft': [value: string]
  reply: []
  resolve: []
  'delete-reply': [index: number]
  'delete-all': []
  close: []
}>()

const anchorStyle = computed(() => ({
  left: `${props.cell.left}px`,
  top: `${props.cell.top}px`,
  width: `${props.cell.width}px`,
  height: `${props.cell.height}px`,
}))

function time(ts: number | undefined) {
  if (!ts) return ''
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return __('just now')
  const m = Math.round(s / 60)
  if (m < 60) return __('{0}m ago', [m])
  const h = Math.round(m / 60)
  if (h < 24) return __('{0}h ago', [h])
  return new Date(ts).toLocaleDateString()
}

const box = useTemplateRef<{ focus: () => void }>('box')
watch(box, (el) => el?.focus())

const panel = useTemplateRef<HTMLElement>('panel')
function closeOnPressOutside(event: PointerEvent) {
  if (event.target instanceof Node && panel.value?.contains(event.target)) return
  emit('close')
}
onMounted(() => document.addEventListener('pointerdown', closeOnPressOutside, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', closeOnPressOutside, true))
</script>

<style scoped>
.sn-note-anchor {
  position: fixed;
  pointer-events: none;
}
.sn-comment-panel {
  display: flex;
  flex-direction: column;
  @apply gap-2;
  @apply w-65;
  @apply p-3;
}
.sn-comment-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.sn-comment-title {
  @apply text-xs;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--ink-gray-7);
  text-transform: uppercase;
}
.sn-comment-hactions {
  display: flex;
  align-items: center;
  @apply gap-0.5;
}
.sn-comment-thread {
  display: flex;
  flex-direction: column;
  @apply gap-2.5;
  @apply max-h-60;
  overflow-y: auto;
}
.sn-comment-reply {
  display: flex;
  flex-direction: column;
  @apply gap-0.5;
}
.sn-comment-reply-head {
  display: flex;
  align-items: center;
  @apply gap-1.5;
}
.sn-comment-author {
  @apply text-xs;
  font-weight: 600;
  color: var(--ink-gray-9);
}
.sn-comment-time {
  @apply text-2xs;
  color: var(--ink-gray-5);
}
.sn-comment-del {
  margin-left: auto;
  opacity: 0;
}
.sn-comment-reply:hover .sn-comment-del,
.sn-comment-del:focus-visible {
  opacity: 1;
}
.sn-comment-text {
  @apply text-sm;
  color: var(--ink-gray-8);
  white-space: pre-wrap;
  word-break: break-word;
}
.sn-comment-actions {
  display: flex;
  @apply gap-1.5;
  justify-content: flex-end;
}
</style>
