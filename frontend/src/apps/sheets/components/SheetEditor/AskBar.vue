<template>
  <FloatingPanel class="ab-bar" @keydown.esc.stop="emit('close')">
    <div class="ab-input-row">
      <span class="ab-spark" aria-hidden="true">{{ __('✨') }}</span>
      <TextInput
        ref="inputRef"
        v-model="text"
        type="text"
        variant="ghost"
        size="md"
        class="min-w-0 flex-1"
        :placeholder="
          __('Ask about {0}…  e.g. “sum each column below”', [
            selectionLabel || __('your selection'),
          ])
        "
        :disabled="busy"
        autocomplete="off"
        @keydown.enter="onEnter"
      />
      <Spinner v-if="busy" size="sm" />
      <Button
        v-else
        variant="solid"
        size="sm"
        :label="__('Ask')"
        :disabled="!text.trim()"
        @click="onEnter"
      />
      <Button variant="ghost" icon="lucide-x" :aria-label="__('Close')" @click="emit('close')" />
    </div>

    <Badge
      v-if="error"
      theme="red"
      variant="subtle"
      size="sm"
      class="ab-msg"
      :label="error"
      :title="error"
    />

    <p v-if="answer" class="ab-answer">{{ answer }}</p>

    <div v-if="pending" class="ab-keep-row">
      <span class="ab-keep-text">
        {{
          pending.count === 1
            ? __('Applied to 1 cell.')
            : __('Applied to {0} cells.', [pending.count])
        }}
      </span>
      <div class="ab-keep-actions">
        <Button variant="ghost" size="sm" :label="__('Undo')" @click="emit('undo')" />
        <Button variant="solid" size="sm" :label="__('Keep')" @click="emit('keep')" />
      </div>
    </div>
  </FloatingPanel>
</template>

<script setup lang="ts">
import { Badge, Button, Spinner, TextInput } from 'frappe-ui'
import { nextTick, onMounted, ref } from 'vue'

import FloatingPanel from './FloatingPanel.vue'

withDefaults(
  defineProps<{
    busy?: boolean
    selectionLabel?: string
    error?: string
    answer?: string
    pending?: { count: number } | null
  }>(),
  {
    busy: false,
    selectionLabel: '',
    error: '',
    answer: '',
    pending: null,
  },
)
const emit = defineEmits<{
  submit: [text: string]
  close: []
  keep: []
  undo: []
}>()

const text = ref('')
const inputRef = ref<{ focus?: () => void } | null>(null)

function onEnter() {
  const t = text.value.trim()
  if (!t) return
  emit('submit', t)
}

onMounted(async () => {
  await nextTick()
  inputRef.value?.focus?.()
})
</script>

<style scoped>
.ab-bar {
  @apply top-24 px-3 py-2.5;
  left: 50%;
  transform: translateX(-50%);
  width: min(620px, calc(100vw - 32px));
}
.ab-input-row {
  @apply gap-2;
  display: flex;
  align-items: center;
}
.ab-spark {
  @apply text-base;
  line-height: 1;
}

.ab-msg {
  @apply mt-2;
  display: block;
  max-width: 100%;
}
.ab-answer {
  @apply text-sm mx-0.5 mt-2;
  line-height: 1.5;
  color: var(--ink-gray-8);
  white-space: pre-wrap;
}

.ab-keep-row {
  @apply gap-3 mt-2.5 pt-2.5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  @apply border-t border-t-outline-gray-1;
}
.ab-keep-text {
  @apply text-sm;
  color: var(--ink-gray-6);
}
.ab-keep-actions {
  @apply gap-2;
  display: flex;
}
</style>
