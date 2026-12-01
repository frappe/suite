<template>
  <Meeting v-if="selected?.backend === 'meet'" :key="meetingId" />
  <PlatformMeeting
    v-else-if="selected?.backend === 'alternate'"
    :key="meetingId"
    :meeting-id="meetingId"
    :route="selected"
    @reload-route="load"
  />
  <div v-else class="fixed inset-0 grid place-items-center bg-surface-base" data-theme="dark">
    <div v-if="error" class="space-y-4 px-6 text-center text-ink-gray-9" role="alert">
      <p>{{ error }}</p>
      <Button :label="__('Try again')" @click="load" />
    </div>
    <p v-else class="text-ink-gray-7" role="status">{{ __('Loading meeting…') }}</p>
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, defineAsyncComponent, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { translate as __ } from '@/platform/translation'

import { loadMeetingMediaRoute, type MediaRoute } from '../media/route'
import Meeting from './Meeting.vue'

const PlatformMeeting = defineAsyncComponent(() => import('./PlatformMeeting.vue'))
const route = useRoute()
const meetingId = computed(() => String(route.params.meetingId ?? ''))
const routeEnabled = window.meet_media_routing === true
const selected = shallowRef<MediaRoute | undefined>(routeEnabled ? undefined : { backend: 'meet' })
const error = ref('')
let controller: AbortController | undefined

async function load() {
  controller?.abort()
  const request = (controller = new AbortController())
  selected.value = undefined
  error.value = ''
  try {
    const result = await loadMeetingMediaRoute(meetingId.value, request.signal)
    if (!request.signal.aborted) selected.value = result
  } catch {
    if (!request.signal.aborted) error.value = __('Could not load the meeting. Try again.')
  }
}

if (routeEnabled) watch(meetingId, load, { immediate: true })
onScopeDispose(() => controller?.abort())
</script>
