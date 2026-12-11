<template>
  <Dialog
    :open="open"
    size="4xl"
    bare
    @update:open="(to: boolean) => (to ? (open = true) : form?.requestClose())"
    @after-leave="emit('afterLeave')"
  >
    <DatesFirstForm
      ref="form"
      :start
      :event
      :loading
      :ask-before-leaving
      :created-action
      :shown="open"
      @saved="saved"
      @created="(made: CreatedEvent) => emit('created', made)"
      @close="open = false"
    />
  </Dialog>
</template>

<script setup lang="ts">
import { Dialog } from 'frappe-ui'
import { useTemplateRef } from 'vue'

import DatesFirstForm from '@/apps/calendar/components/DatesFirst/DatesFirstForm.vue'
import type { DatesFirstStart } from '@/apps/calendar/components/DatesFirst/kinds'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'

const {
  start,
  event = null,
  loading,
  askBeforeLeaving,
  createdAction,
} = defineProps<{
  start: DatesFirstStart
  /** An event to edit: the form opens on it, without the kinds to pick from. */
  event?: EditedEvent | null
  /** The account and its calendars are still coming: the dialog shows, the form waits. */
  loading?: boolean
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: []; created: [event: CreatedEvent]; afterLeave: [] }>()

const form = useTemplateRef('form')

const saved = () => {
  emit('saved')
  open.value = false
}
</script>
