<template>
  <Dialog v-model:open="open" :title="__('Share a document')" size="lg">
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-2.5">
        <span class="text-sm text-ink-gray-6">{{ __('Create and share') }}</span>
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Button
            v-for="choice in newTypes"
            :key="choice.type"
            class="!h-auto flex-col !gap-2.5 border border-outline-gray-2 !px-1 !py-4"
            :label="choice.label"
            :loading="busy === choice.type"
            :disabled="!!busy"
            @click="
              share(choice.type, (replace) => controller.startNew(choice.type, role, replace))
            "
          >
            <template #prefix><AppIcon :name="choice.icon" theme="dark" class="size-8" /></template>
          </Button>
        </div>
      </div>

      <Button
        class="!h-auto !justify-start border border-outline-gray-2 !p-3"
        icon-left="lucide-folder-open"
        :label="__('Choose from Drive…')"
        :loading="busy === 'existing'"
        :disabled="!!busy"
        @click="shareExisting"
      >
        <template #suffix
          ><span class="lucide-chevron-right ml-auto size-4 text-ink-gray-5"
        /></template>
      </Button>

      <div
        class="flex flex-wrap items-center justify-between gap-3 border-t border-outline-gray-2 pt-4"
      >
        <div>
          <span
            id="share-document-role"
            class="flex items-center gap-2 text-sm font-medium text-ink-gray-8"
          >
            <span class="lucide-users size-4" />
            {{ __('People in the call') }}
          </span>
          <p class="mt-1 text-p-xs text-ink-gray-5">
            {{
              role === 'edit'
                ? __('Guests in the call can view but not edit.')
                : __('Everyone in the call can only view.')
            }}
          </p>
        </div>
        <div
          class="flex rounded-8 bg-surface-gray-2 p-0.5"
          role="radiogroup"
          aria-labelledby="share-document-role"
        >
          <Button
            v-for="choice in roles"
            :key="choice.value"
            role="radio"
            :aria-checked="role === choice.value"
            variant="ghost"
            :class="role === choice.value ? '!bg-surface-gray-4 shadow-sm' : 'text-ink-gray-6'"
            :label="choice.label"
            @click="role = choice.value"
          />
        </div>
      </div>
    </div>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog } from 'frappe-ui'
import { ref } from 'vue'

import { useDriveDialogs } from '@/apps/drive'
import { AppIcon, type AppIconName } from '@/platform/app-icons'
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
const newTypes: { type: NewDocumentType; label: string; icon: AppIconName }[] = [
  { type: 'Writer Document', label: __('Document'), icon: 'writer' },
  { type: 'Sheet', label: __('Spreadsheet'), icon: 'sheets' },
  { type: 'Presentation', label: __('Presentation'), icon: 'slides' },
  { type: 'Drawing', label: __('Whiteboard'), icon: 'draw' },
]

async function share(kind: NewDocumentType | 'existing', run: (replace: boolean) => Promise<void>) {
  busy.value = kind
  try {
    try {
      await run(false)
    } catch (error) {
      if (!(error instanceof TransportError) || error.type !== 'ContentShareActive') throw error
      const replacing = await confirm({
        title: __('Replace what’s being shared?'),
        message:
          error.message && error.message !== 'Conflict'
            ? error.message
            : __('This will stop sharing the current document for everyone in the call.'),
        confirmLabel: __('Replace'),
      })
      if (!replacing) return
      await run(true)
    }
    open.value = false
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
  await share('existing', (replace) => props.controller.start(picked.name, role.value, replace))
}
</script>
