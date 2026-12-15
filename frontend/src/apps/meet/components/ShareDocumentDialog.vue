<template>
  <Dialog v-model:open="open" :title="__('Share a document')" size="md">
    <div class="flex flex-col gap-5">
      <div class="flex flex-col gap-2">
        <span id="share-document-role" class="text-sm font-medium text-ink-gray-7">
          {{ __('People in the call') }}
        </span>
        <div class="flex gap-2" role="radiogroup" aria-labelledby="share-document-role">
          <Button
            v-for="choice in roles"
            :key="choice.value"
            role="radio"
            :aria-checked="role === choice.value"
            :variant="role === choice.value ? 'subtle' : 'ghost'"
            :label="choice.label"
            @click="role = choice.value"
          />
        </div>
        <p v-if="role === 'edit'" class="text-p-sm text-ink-gray-5">
          {{ __('Guests in the call can view but not edit.') }}
        </p>
      </div>

      <div class="flex flex-col gap-2">
        <span class="text-sm font-medium text-ink-gray-7">{{ __('Start something new') }}</span>
        <div class="grid grid-cols-2 gap-2">
          <Button
            v-for="choice in newTypes"
            :key="choice.type"
            :icon-left="choice.icon"
            :label="choice.label"
            :loading="busy === choice.type"
            :disabled="!!busy"
            @click="shareNew(choice.type)"
          />
        </div>
      </div>

      <Button
        icon-left="lucide-folder-open"
        :label="__('Choose from Drive…')"
        :disabled="!!busy"
        @click="shareExisting"
      />
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog } from 'frappe-ui'
import { ref } from 'vue'

import { useDriveDialogs } from '@/apps/drive'
import { confirm, refusalText, toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import type {
  ContentShareController,
  NewDocumentType,
  ShareRole,
} from '../composables/useContentShare'

const props = defineProps<{ controller: ContentShareController }>()
const open = defineModel<boolean>('open', { required: true })
const dialogs = useDriveDialogs()
const role = ref<ShareRole>('edit')
const busy = ref<NewDocumentType | 'existing' | null>(null)

const roles: { value: ShareRole; label: string }[] = [
  { value: 'edit', label: __('Can edit') },
  { value: 'view', label: __('Can view') },
]
const newTypes: { type: NewDocumentType; label: string; icon: string }[] = [
  { type: 'Writer Document', label: __('Document'), icon: 'lucide-file-text' },
  { type: 'Sheet', label: __('Spreadsheet'), icon: 'lucide-sheet' },
  { type: 'Presentation', label: __('Presentation'), icon: 'lucide-presentation' },
  { type: 'Drawing', label: __('Whiteboard'), icon: 'lucide-pen-tool' },
]

async function share(run: (replace: boolean) => Promise<void>) {
  try {
    await run(false)
  } catch (error) {
    if (!(error instanceof TransportError) || error.type !== 'ContentShareActive') throw error
    const replacing = await confirm({
      title: __('Replace what’s being shared?'),
      message: error.message,
      confirmLabel: __('Replace'),
    })
    if (!replacing) return
    await run(true)
  }
  open.value = false
}

async function shareNew(type: NewDocumentType) {
  busy.value = type
  try {
    await share((replace) => props.controller.startNew(type, role.value, replace))
  } catch (error) {
    toast.error(refusalText(error, __('Could not share the document')))
  } finally {
    busy.value = null
  }
}

async function shareExisting() {
  const picked = await dialogs.pickFile({
    title: __('Share a document'),
    action: __('Share'),
    doctypes: newTypes.map((choice) => choice.type),
  })
  if (!picked) return
  busy.value = 'existing'
  try {
    await share((replace) => props.controller.start(picked.name, role.value, replace))
  } catch (error) {
    toast.error(refusalText(error, __('Could not share the document')))
  } finally {
    busy.value = null
  }
}
</script>
