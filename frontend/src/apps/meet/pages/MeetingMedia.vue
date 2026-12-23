<template>
  <PlatformMeeting
    v-if="call"
    :key="meetingId"
    :meeting-id="meetingId"
    :route="call"
    @reload-route="load"
  />
  <div v-else class="fixed inset-0 grid place-items-center bg-surface-base" data-theme="dark">
    <MeetStatusScreen
      v-if="problem"
      icon="lucide-circle-alert"
      :title="problem.title"
      :description="problem.description"
      :action-label="__('Try again')"
      @action="load"
    />
    <p v-else class="text-ink-gray-7" role="status">{{ __('Loading meeting…') }}</p>
  </div>
  <PlatformMeeting
    v-else-if="call"
    :key="call.id"
    :meeting-id="meetingId"
    :route="call.route"
    @reload-route="load"
  />
  <Meeting v-else :key="meetingId" />
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onScopeDispose, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import MeetStatusScreen from '../components/MeetStatusScreen.vue'
import { loadMeetingMediaRoute, type CallRoute } from '../media/route'

const route = useRoute()
const session = useSession()
const meetingId = computed(() => String(route.params.meetingId ?? ''))
const call = shallowRef<CallRoute>()
const problem = shallowRef<{ title: string; description: string }>()
let controller: AbortController | undefined

function load() {
  controller?.abort()
  const request = (controller = new AbortController())
  call.value = undefined
  problem.value = undefined
  try {
    const result = await loadMeetingMediaRoute(meetingId.value, request.signal)
    if (request.signal.aborted) return
    if (!('unavailable' in result)) call.value = result
    else if (result.unavailable === 'unconnected')
      problem.value = {
        title: __('Calls are not set up on this site'),
        description: __('Ask your administrator to connect this site to Suite Cloud.'),
      }
    else if (session.status.value === 'guest')
      window.location.href = `/login?redirect-to=${encodeURIComponent(`/meet/${meetingId.value}`)}`
    else
      problem.value = {
        title: __('You can’t join this meeting'),
        description: __('Check the link, or ask the host to invite you.'),
      }
  } catch {
    if (!request.signal.aborted)
      problem.value = {
        title: __('Could not load the meeting'),
        description: __('Check your connection and try again.'),
      }
  }
}

watch(meetingId, load, { immediate: true })
onScopeDispose(() => controller?.abort())
</script>
