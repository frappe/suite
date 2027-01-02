<template>
  <Combobox
    :model-value="null"
    v-model:open="open"
    :options="fields"
    :placeholder="__('Search fields…')"
    :empty-text="__('No matching fields')"
    @update:model-value="onPick"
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

<script setup lang="ts">
import { Combobox, type ComboboxOption } from 'frappe-ui'
import { onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'

defineProps<{
  fields: ComboboxOption[]
}>()
const emit = defineEmits<{
  select: [field: string]
  opened: []
  closed: []
}>()

const open = ref(false)
const wrap = useTemplateRef<HTMLElement>('wrap')

function focusLost() {
  const el = document.activeElement
  return !el || el === document.body || !el.isConnected || Boolean(el.closest('[data-selection]'))
}

watch(open, (isOpen) => {
  if (isOpen) emit('opened')
  else emit('closed')
  if (isOpen) return
  setTimeout(() => {
    if (focusLost()) wrap.value?.querySelector('button')?.focus({ preventScroll: true })
  })
})

function onPick(f: string | number | null | undefined) {
  if (f != null) emit('select', String(f))
}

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
