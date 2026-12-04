<script setup lang="ts">
import { Button, Switch } from 'frappe-ui'
import { computed, useId } from 'vue'

import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'
import { MeetIcon } from '@/apps/meet'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const {
  on,
  url,
  toggleable = true,
  pickable = true,
} = defineProps<{
  on: boolean
  rooms: { room: string; title: string | null; meeting_url: string }[]
  label: string
  url?: string
  newLabel?: string
  toggleable?: boolean
  pickable?: boolean
}>()

const emit = defineEmits<{ toggle: [on: boolean]; pick: [url: string | null] }>()

const id = useId()
const fullUrl = computed(() => (url ? new URL(url, window.location.origin).href : ''))
const shortUrl = computed(() => {
  if (!fullUrl.value) return ''
  const link = new URL(fullUrl.value)
  const path = link.pathname.replace(/^\//, '')
  return link.origin === window.location.origin ? path : `${link.host}/${path}`
})
const showsLink = computed(() => on && (pickable || !!url))

async function copyLink() {
  try {
    await navigator.clipboard.writeText(fullUrl.value)
  } catch {
    toast.error(__('Could not copy the link'))
    return
  }
  toast.success(__('Link copied'))
}
</script>

<template>
  <div class="rounded-7 border-outline-gray-2 border">
    <div
      class="flex h-10 items-center gap-2 px-3.5"
      :class="showsLink && 'border-outline-gray-1 border-b'"
    >
      <MeetIcon class="size-5 shrink-0 text-[#E54E17]" />
      <span :id class="leading-tighter flex-1 text-base font-medium">{{
        __('Meet video call')
      }}</span>
      <slot v-if="!showsLink" name="actions" />
      <Switch
        v-if="toggleable"
        :model-value="on"
        :aria-labelledby="id"
        @update:model-value="emit('toggle', $event)"
      />
    </div>
    <div v-if="showsLink" class="flex h-12 items-center gap-3 px-3.5">
      <span class="lucide-link text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
      <span class="text-ink-gray-7 leading-tighter flex-1 text-base">{{ __('Link') }}</span>
      <div class="-me-2 flex min-w-0 shrink items-center">
        <div v-if="pickable" class="flex min-w-0">
          <MeetRoomPicker :label :url :rooms :new-label @pick="emit('pick', $event)" />
        </div>
        <Button
          v-else
          variant="ghost"
          class="min-w-0"
          :label="shortUrl"
          :tooltip="__('Copy link')"
          dir="ltr"
          @click="copyLink"
        />
        <div v-if="$slots.actions" class="ms-1 shrink-0"><slot name="actions" /></div>
      </div>
    </div>
  </div>
</template>
