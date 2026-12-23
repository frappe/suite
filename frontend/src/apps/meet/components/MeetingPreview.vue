<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-y-auto bg-surface-base">
    <div
      class="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-8 p-5 text-ink-gray-8 lg:flex-row lg:items-center lg:gap-10 lg:px-6 lg:py-8"
    >
      <div class="flex min-w-0 flex-1 items-center justify-center lg:flex-[2]">
        <div
          class="relative aspect-video w-full overflow-hidden rounded-7 bg-black shadow-xl lg:aspect-[3/2]"
        >
          <ParticipantTile
            class="h-full w-full"
            :participant="previewParticipant"
            :is-local="true"
            :is-video-enabled="
              isCameraOn && (useStockAdmission || Boolean(mediaStream?.getVideoTracks().length))
            "
            :is-audio-enabled="isMicOn"
            :audio-stream="mediaStream"
            :video-ref="previewVideoRef"
            :show-pin-button="false"
            :show-reaction="false"
            :show-raised-hand="false"
            :show-audio-state="isMicOn"
            :show-network-state="false"
            :tile-background-class="'bg-black'"
            :avatar-background-class="'bg-surface-gray-3'"
          />

          <PreviewToolbar
            :meeting-id="meetingId"
            :is-mic-on="isMicOn"
            :is-camera-on="isCameraOn"
            :camera-permission-granted="cameraPermissionGranted"
            :microphone-permission-granted="microphonePermissionGranted"
            @toggle-microphone="$emit('toggle-microphone')"
            @toggle-camera="$emit('toggle-camera')"
            @device-changed="$emit('device-changed', $event)"
          />
        </div>
      </div>

      <div class="flex w-full items-center lg:w-[24rem] lg:shrink-0">
        <div class="flex w-full flex-col">
          <p v-if="props.meetingTitle" class="mb-3 truncate text-base-medium text-ink-gray-7">
            {{ props.meetingTitle }}
          </p>

          <h2 class="mb-7 text-3xl-semibold text-ink-gray-9">{{ __('Ready to join?') }}</h2>

          <p v-if="!isGuest && isCurrentUserPresent" class="text-base text-ink-gray-7">
            {{ __("You're in this meeting on another device") }}
          </p>
          <AvatarGroup
            v-if="
              !isGuest &&
              props.previewParticipants !== undefined &&
              (!isCurrentUserPresent || otherParticipants.length)
            "
            :participants="otherParticipants"
            :max-displayed="2"
            :show-text="true"
            alignment="left"
          />
          <div
            v-else-if="!isGuest && !useStockAdmission && props.previewParticipants === undefined"
            class="min-h-[4.5rem]"
          />

          <form class="mt-7 space-y-3" @submit.prevent="handleJoin">
            <FormControl
              v-if="isGuest"
              ref="guestNameInputRef"
              v-model="guestName"
              type="text"
              :label="__('Your name')"
              :placeholder="__('John Doe')"
              :maxlength="50"
              autocomplete="off"
            />

            <Button
              type="submit"
              variant="solid"
              size="lg"
              :loading="isConnecting"
              :disabled="isGuest && !guestName.trim()"
              class="w-full"
            >
              <template #prefix>
                <span class="lucide-video h-5 w-5" aria-hidden="true" />
              </template>
              {{ __('Join meeting') }}
            </Button>
          </form>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, FormControl } from 'frappe-ui'
import { computed, nextTick, onMounted, ref, watch } from 'vue'

import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import AvatarGroup from '../components/AvatarGroup.vue'
import ParticipantTile from '../components/ParticipantTile.vue'
import PreviewToolbar from '../components/PreviewToolbar.vue'
import type { Participant, ParticipantPreview } from '../types'
import { getInitials } from '../utils/text'

interface VideoElement {
  $el?: HTMLElement | { querySelector: (sel: string) => HTMLInputElement | null }
}

const props = defineProps<{
  meetingId: string
  previewParticipants?: ParticipantPreview[]
  meetingTitle?: string
  isCameraOn?: boolean
  isMicOn?: boolean
  mediaStream?: MediaStream | null
  cameraPermissionGranted?: boolean
  microphonePermissionGranted?: boolean
  isConnecting?: boolean
  currentUserName?: string
  setLocalVideoRef?: ((el: HTMLVideoElement | null) => void) | null
}>()

const emit = defineEmits<{
  'toggle-microphone': []
  'toggle-camera': []
  'join-from-preview': []
  'device-changed': [event: unknown]
  'request-guest-join': [guestName: string]
}>()

const session = useSession()
const guestName = ref('')

onMounted(() => {
  if (props.currentUserName && isGuest.value) guestName.value = props.currentUserName
})
const guestNameInputRef = ref<VideoElement | null>(null)

const isGuest = computed(() => session.status.value !== 'authenticated')

const previewName = computed(() => {
  if (isGuest.value) {
    return guestName.value.trim() || __('You')
  }
  return props.currentUserName || __('You')
})

const previewParticipant = computed<Participant>(() => ({
  user_id: 'preview-local-user',
  user_name: previewName.value,
  avatar: null,
  initials: getInitials(previewName.value),
  audio_enabled: props.isMicOn,
  video_enabled: props.isCameraOn,
}))

const previewVideoRef = (el: unknown) => {
  props.setLocalVideoRef?.(el instanceof HTMLVideoElement ? el : null)
}

const otherParticipants = computed(() =>
  (props.previewParticipants ?? []).filter(
    (participant) => participant.user_id !== session.user.value?.id,
  ),
)
const isCurrentUserPresent = computed(
  () => otherParticipants.value.length < (props.previewParticipants ?? []).length,
)

watch(guestNameInputRef, (inputRef) => {
  if (inputRef) {
    nextTick(() => {
      const input = inputRef.$el?.querySelector('input')
      input?.focus()
    })
  }
})

const handleJoin = () => {
  if (props.isConnecting) return
  if (isGuest.value) emit('request-guest-join', guestName.value.trim())
  else emit('join-from-preview')
}
</script>
