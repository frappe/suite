<script setup lang="ts">
import { Switch } from 'frappe-ui'

import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'
import { MeetIcon } from '@/apps/meet'
import { translate as __ } from '@/platform/translation'

const {
  on,
  pickable = true,
  size = 'md',
} = defineProps<{
  on: boolean
  pickable?: boolean
  rooms: { room: string; title: string | null; meeting_url: string }[]
  label: string
  url?: string
  size?: 'sm' | 'md'
}>()

const emit = defineEmits<{ toggle: [on: boolean]; pick: [url: string | null] }>()
</script>

<template>
  <MeetIcon class="shrink-0 text-[#E54E17]" :class="size === 'sm' ? 'size-4' : 'size-6'" />
  <div v-if="on && pickable" class="flex min-w-0 flex-1 items-center gap-1">
    <div class="min-w-0" :class="size === 'md' && '-ms-2'">
      <MeetRoomPicker
        :label
        :url
        :rooms
        :size="size === 'sm' ? 'sm' : undefined"
        @pick="emit('pick', $event)"
      />
    </div>
    <slot />
  </div>
  <span v-else class="min-w-0 flex-1 truncate" :class="size === 'md' && 'text-base leading-7'">
    {{ __('Meet video call') }}
  </span>
  <Switch
    :model-value="on"
    :aria-label="__('Meet video call')"
    @update:model-value="emit('toggle', $event)"
  />
</template>
