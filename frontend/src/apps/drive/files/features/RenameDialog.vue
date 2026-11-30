<template>
  <Dialog v-model:open="open" :title="__('Rename')" size="md">
    <form ref="form" class="space-y-4" @submit.prevent="submit">
      <FormControl v-model="title" :label="__('Name')" required :error="mutation.error?.message" />
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="open = false" />
        <Button
          type="submit"
          variant="solid"
          theme="gray"
          :label="__('Rename')"
          :loading="mutation.isPending"
        />
      </div>
    </form>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, FormControl } from 'frappe-ui'
import { nextTick, ref, useTemplateRef, watch } from 'vue'

import { api, useMutation } from '@/api'
import type { DriveNode } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

import { selectStem } from '../internal/filename'

const props = defineProps<{ node: DriveNode | null }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ renamed: [node: DriveNode] }>()
const title = ref('')
const form = useTemplateRef('form')
const mutation = useMutation(api.drive.nodes.rename, { silent: true })

watch(
  () => props.node,
  (node) => {
    title.value = node?.title ?? ''
  },
  { immediate: true },
)

watch([open, () => props.node?.name], () => mutation.reset())

let selecting: AbortController | undefined
watch(
  open,
  async (isOpen) => {
    selecting?.abort()
    if (!isOpen) return
    const session = (selecting = new AbortController())
    await nextTick()
    requestAnimationFrame(() => {
      const input = form.value?.querySelector('input')
      if (!input || session.signal.aborted) return
      const select = () => {
        if (props.node?.kind === 'file') selectStem(input)
        else input.select()
      }
      const listen = { signal: session.signal }
      input.addEventListener('focus', () => queueMicrotask(select), listen)
      input.addEventListener('pointerdown', () => session.abort(), listen)
      input.addEventListener('keydown', () => session.abort(), listen)
      input.focus()
      select()
    })
  },
  { immediate: true },
)

async function submit() {
  if (!props.node || !title.value.trim()) return
  const renamed = await mutation.run({ node: props.node.name, title: title.value.trim() })

  emit('renamed', renamed)
  open.value = false
}
</script>
