<template>
  <div class="ab-wrap" @keydown.esc.stop="emit('close')">
    <div class="ab-card">
      <div class="ab-input-row">
        <span class="ab-spark" aria-hidden="true">{{ __('✨') }}</span>
        <TextInput
          ref="inputRef"
          v-model="text"
          type="text"
          variant="ghost"
          size="md"
          class="ab-input"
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
        :tooltip="error"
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
    </div>
  </div>
</template>

<script setup>
import { Badge, Button, Spinner, TextInput } from 'frappe-ui'
import { nextTick, onMounted, ref } from 'vue'

defineProps({
  busy: { type: Boolean, default: false },
  selectionLabel: { type: String, default: '' },
  error: { type: String, default: '' },
  answer: { type: String, default: '' },
  pending: { type: Object, default: null },
})
const emit = defineEmits(['submit', 'close', 'keep', 'undo'])

const text = ref('')
const inputRef = ref(null)

function onEnter() {
  const t = text.value.trim()
  if (!t) return
  emit('submit', t)
}

onMounted(async () => {
  await nextTick()
  inputRef.value?.focus()
})
</script>

<style scoped>
.ab-wrap {
  position: fixed;
  top: 96px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 600;
  width: min(620px, calc(100vw - 32px));
}
.ab-card {
  @apply rounded-6 shadow-2xl;
  background: var(--surface-elevation-2);
  border: 1px solid var(--outline-gray-2);
  padding: 10px 12px;
}
.ab-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ab-spark {
  @apply text-base;
  line-height: 1;
}
.ab-input {
  flex: 1;
  min-width: 0;
}

.ab-msg {
  display: block;
  margin: 8px 0 0;
  max-width: 100%;
}
.ab-answer {
  @apply text-sm;
  margin: 8px 2px 0;
  line-height: 1.5;
  color: var(--ink-gray-8);
  white-space: pre-wrap;
}

.ab-keep-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--outline-gray-1);
}
.ab-keep-text {
  @apply text-sm;
  color: var(--ink-gray-6);
}
.ab-keep-actions {
  display: flex;
  gap: 8px;
}
</style>
