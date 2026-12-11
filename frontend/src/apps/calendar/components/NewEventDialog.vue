<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import DatesFirstDialog from '@/apps/calendar/components/DatesFirst/DatesFirstDialog.vue'
import type { DatesFirstStart } from '@/apps/calendar/components/DatesFirst/kinds'
import { useCalendarBody } from '@/apps/calendar/composables/useCalendarBody'
import { userStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { CreatedEvent, NewEventDraft } from '@/apps/calendar/utils/newEventDraft'
import { useHistoryEntry } from '@/platform/history-entry'
import { translate as __ } from '@/platform/translation'

const { draft, from } = defineProps<{ draft: NewEventDraft; from: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: [event: CreatedEvent]; afterLeave: [] }>()

const store = userStore()
const route = useRoute()
const router = useRouter()

provide('$dayjs', dayjs)

const shown = computed({
  get: () => open.value && route.fullPath === from,
  set: (value) => (open.value = value),
})
watch(
  () => route.fullPath,
  (path) => {
    if (path !== from) open.value = false
  },
  { immediate: true },
)
useHistoryEntry(shown)
let showed = false
watch(
  shown,
  (value) => {
    if (value) showed = true
    else if (!showed) emit('afterLeave')
  },
  { immediate: true },
)

const loading = ref(true)
void store.loadForEventForm().then(() => (loading.value = false))

useCalendarBody()

const start: DatesFirstStart = { day: new Date(), kind: 'event', draft }

const openInCalendar = ({ id, account, date }: CreatedEvent) => ({
  label: __('View in Calendar'),
  onClick: () =>
    void router.push({
      path: `/calendar/account/${encodeURIComponent(account)}/day/${dayjs(date).format('YYYY/M/D')}`,
      query: { event: id },
    }),
})
</script>

<template>
  <Teleport to="body">
    <DatesFirstDialog
      v-model:open="shown"
      :start="start"
      :loading="loading"
      :created-action="openInCalendar"
      ask-before-leaving
      @created="(event) => emit('saved', event)"
      @after-leave="emit('afterLeave')"
    />
  </Teleport>
</template>
