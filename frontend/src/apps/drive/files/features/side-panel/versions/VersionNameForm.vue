<script setup lang="ts">
import { TextInput } from 'frappe-ui'
import { useTemplateRef } from 'vue'

const props = defineProps<{ label: string; isSaving: boolean }>()
const name = defineModel<string>({ required: true })
const emit = defineEmits<{ save: [isLeaving: boolean]; cancel: [] }>()
const form = useTemplateRef<HTMLFormElement>('form')
const input = useTemplateRef<{ focus(): void }>('input')

function noteFocusOut() {
  setTimeout(() => {
    if (form.value && !props.isSaving && !form.value.contains(document.activeElement)) {
      emit('save', true)
    }
  })
}

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <form ref="form" @submit.prevent="emit('save', false)" @focusout="noteFocusOut">
    <TextInput
      ref="input"
      v-model="name"
      variant="outline"
      :placeholder="__('Name this version')"
      :aria-label="label"
      :disabled="isSaving"
      @keydown.enter.prevent="emit('save', false)"
      @keydown.esc.prevent="emit('cancel')"
    />
  </form>
</template>
