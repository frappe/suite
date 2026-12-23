<script setup lang="ts">
import { TextInput } from 'frappe-ui'
import { ref } from 'vue'

defineProps<{ label: string; isSaving: boolean }>()
const name = defineModel<string>({ required: true })
const emit = defineEmits<{ save: []; cancel: [] }>()
const input = ref<{ focus(): void } | null>(null)

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <form @submit.prevent="emit('save')">
    <TextInput
      ref="input"
      v-model="name"
      variant="outline"
      :placeholder="__('Name this version')"
      :aria-label="label"
      :disabled="isSaving"
      @keydown.enter.prevent="emit('save')"
      @keydown.esc.prevent="emit('cancel')"
    />
  </form>
</template>
