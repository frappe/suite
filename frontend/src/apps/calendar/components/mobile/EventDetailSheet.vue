<template>
  <BottomSheet :open="!!calendarEvent" @update:open="(open) => !open && emit('close')">
    <EventDetail
      v-if="shown"
      :key="shown.id + (shown.recurrence_id ?? '')"
      :calendar-event="shown"
      variant="sheet"
      @close="emit('close')"
      @edit="emit('edit')"
      @reload-events="emit('reloadEvents')"
      @email-participants="(people: MailRecipient[]) => emit('emailParticipants', people)"
    />
  </BottomSheet>
</template>

<script setup lang="ts">
import { BottomSheet } from 'frappe-ui'
import { ref, watch } from 'vue'

import EventDetail from '@/apps/calendar/components/EventDetail.vue'
import type { CalendarEventItem } from '@/apps/calendar/types/doctypes'
import type { MailRecipient } from '@/apps/mail'

const props = defineProps<{ calendarEvent: CalendarEventItem | null }>()

const shown = ref(props.calendarEvent)

watch(
  () => props.calendarEvent,
  (event) => event && (shown.value = event),
)

const emit = defineEmits<{
  close: []
  edit: []
  reloadEvents: []
  emailParticipants: [people: MailRecipient[]]
}>()
</script>
