<script setup lang="ts">
import { until } from '@vueuse/core'
import { Button, Combobox } from 'frappe-ui'
import { computed, ref } from 'vue'

import { getMeetUrl } from '@/apps/calendar/utils'
import { NewMeetDialog } from '@/apps/meet'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{
  rooms: { room: string; title: string | null; meeting_url: string }[]
  label: string
  url?: string
  size?: 'sm' | 'md'
  newLabel?: string
}>()

const emit = defineEmits<{ pick: [url: string | null] }>()

const ROOM_LIST_WAIT_MS = 5000

const query = ref('')
const typed = computed(() => query.value.trim())
const named = (name: string) =>
  props.rooms.some((room) =>
    [room.title, room.room, `meet/${room.room}`].some(
      (known) => known?.toLowerCase() === name.toLowerCase(),
    ),
  )
const creating = ref(false)
const asked = ref(false)
const startTitle = ref('')

function startCreating() {
  startTitle.value = typed.value
  creating.value = true
  asked.value = true
}

async function pickCreated(made: { code: string; url: string }) {
  const listed = () => props.rooms.find((room) => room.room === made.code)
  await until(() => !!listed()).toBe(true, { timeout: ROOM_LIST_WAIT_MS })
  emit('pick', listed()?.meeting_url ?? made.url)
}

const options = computed(() => [
  {
    group: 'new',
    hideLabel: true,
    options: [
      {
        type: 'custom' as const,
        key: 'new',
        label: props.newLabel ?? __('New for this event'),
        icon: 'lucide-sparkle',
        condition: () => true,
        onClick: () => emit('pick', null),
      },
      {
        type: 'custom' as const,
        key: 'create',
        label: typed.value ? __('Create “{0}”', [typed.value]) : __('Create a meet'),
        icon: 'lucide-plus',
        condition: () => !typed.value || !named(typed.value),
        onClick: startCreating,
      },
    ],
  },
  {
    group: __('Your meets'),
    options: props.rooms.map((room) => ({
      label: room.title || `meet/${room.room}`,
      description: room.title ? `meet/${room.room}` : undefined,
      value: room.meeting_url,
    })),
  },
])
const selectedUrl = computed(
  () =>
    props.rooms.find(({ meeting_url }) => (getMeetUrl(meeting_url) || meeting_url) === props.url)
      ?.meeting_url ?? null,
)
</script>

<template>
  <Combobox
    :model-value="selectedUrl"
    :options="options"
    :placeholder="__('Search meets')"
    :empty-text="__('No matching meets')"
    :aria-label="__('Choose a Meet link')"
    :size="size"
    @update:query="query = $event"
    @update:model-value="typeof $event === 'string' && emit('pick', $event)"
  >
    <template #trigger="{ open }">
      <Button
        :label="label"
        :size="size"
        :aria-expanded="open"
        aria-haspopup="listbox"
        data-meet-picker
        class="max-w-full"
        variant="ghost"
        icon-right="lucide-chevron-down"
      />
    </template>
  </Combobox>
  <NewMeetDialog
    v-if="asked"
    v-model:open="creating"
    :join="false"
    :initial-title="startTitle"
    @created="pickCreated"
  />
</template>
