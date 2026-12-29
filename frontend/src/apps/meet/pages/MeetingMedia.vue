<template>
  <div
    v-if="problem"
    class="fixed inset-0 grid place-items-center bg-surface-base"
    data-theme="dark"
  >
    <MeetStatusScreen
      icon="lucide-circle-alert"
      :title="problem.title"
      :description="problem.description"
      :action-label="__('Try again')"
      @action="load"
    />
  </div>
  <Meeting
    v-else-if="call"
    :key="call.id"
    :meeting-id="meetingId"
    :route="call.route"
    @reload-route="load"
  />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'

import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import MeetStatusScreen from '../components/MeetStatusScreen.vue'
import { loadMeetingMediaRoute, type CallRoute } from '../media/route'
import Meeting from './Meeting.vue'

const route = useRoute()
const session = useSession()
const meetingId = computed(() => String(route.params.meetingId ?? ''))
const call = shallowRef<{ id: number; route: Promise<CallRoute> }>()
const problem = shallowRef<{ title: string; description: string }>()
let controller: AbortController | undefined

function load() {
  controller?.abort()
  const request = (controller = new AbortController())
  problem.value = undefined
  call.value = {
    id: (call.value?.id ?? 0) + 1,
    route: new Promise((resolve) => void open(request, resolve)),
  }
}

async function open(request: AbortController, show: (route: CallRoute) => void) {
  try {
    const result = await loadMeetingMediaRoute(meetingId.value, request.signal)
    if (request.signal.aborted) return
    if (!('unavailable' in result)) show(result)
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
  } catch (error) {
    if (!request.signal.aborted)
      problem.value = {
        title: __('Could not load the meeting'),
        description:
          error instanceof TransportError && error.type === 'RateLimitExceededError'
            ? error.message
            : __('Check your connection and try again.'),
      }
  }
}

watch(meetingId, load, { immediate: true })
onScopeDispose(() => controller?.abort())
</script>
