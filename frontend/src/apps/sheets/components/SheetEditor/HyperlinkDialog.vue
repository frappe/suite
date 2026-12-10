<template>
  <Dialog v-model:open="show" :title="__('Insert hyperlink')" size="sm">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Set the text and the web address of the link in this cell.')
      }}</DialogDescription>
      <div class="sn-form-stack">
        <FormControl v-model="text" :label="__('Display text')" :placeholder="__('Click here')" />
        <FormControl
          v-model="url"
          :label="__('Link URL')"
          :placeholder="__('https://example.com')"
          @keydown.enter="apply"
        />
      </div>
    </template>
    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button variant="solid" @click="apply">{{ __('Apply') }}</Button>
        <Button v-if="hasLink" theme="red" @click="remove">{{ __('Remove') }}</Button>
        <Button @click="show = false">{{ __('Cancel') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, FormControl } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { ref } from 'vue'

defineProps<{ hasLink: boolean }>()
const emit = defineEmits<{ apply: [link: { text: string; url: string }]; remove: [] }>()

const show = ref(false)
const text = ref('')
const url = ref('')

function open(cellText: string, cellUrl: string) {
  text.value = cellText
  url.value = cellUrl
  show.value = true
}
function apply() {
  show.value = false
  emit('apply', { text: text.value, url: url.value })
}
function remove() {
  show.value = false
  emit('remove')
}

defineExpose({ open })
</script>

<style scoped>
.sn-form-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
