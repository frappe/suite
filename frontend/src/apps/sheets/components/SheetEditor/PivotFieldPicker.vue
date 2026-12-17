<template>
  <Combobox
    v-model="picked"
    v-model:open="open"
    :options="fields"
    :placeholder="__('Search fields…')"
    :empty-text="__('No matching fields')"
  >
    <template #trigger="{ open: isOpen }">
      <div class="pfp-wrap">
        <div ref="wrap">
          <slot :is-open="isOpen" />
        </div>
      </div>
    </template>
    <template #search-prefix>
      <span class="lucide-search pfp-search-icon" aria-hidden="true" />
    </template>
  </Combobox>
</template>

<script setup>
import { Combobox } from 'frappe-ui'
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'

defineProps({
  fields: { type: Array, required: true },
})
const emit = defineEmits(['select', 'opened', 'closed'])

const open = ref(false)
const picked = ref(null)
const wrap = useTemplateRef('wrap')

function focusLost() {
  const el = document.activeElement
  return !el || el === document.body || !el.isConnected || Boolean(el.closest('[data-selection]'))
}

watch(open, (isOpen) => {
  emit(isOpen ? 'opened' : 'closed')
  if (isOpen) return
  setTimeout(() => {
    if (focusLost()) wrap.value?.querySelector('button')?.focus({ preventScroll: true })
  })
})

watch(picked, (f) => {
  if (f == null) return
  emit('select', f)
  nextTick(() => {
    picked.value = null
  })
})

onBeforeUnmount(() => {
  if (open.value) emit('closed')
})
</script>

<style scoped>
.pfp-wrap {
  display: block;
}
.pfp-search-icon {
  @apply size-4 shrink-0 text-ink-gray-4;
}
</style>
