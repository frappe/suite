<template>
  <div
    class="flex min-h-11 items-center gap-3 rounded-6 px-3 py-1.5 transition-colors hover:bg-surface-gray-2"
    :data-testid="`people-participant-${participant.user_id}`"
    :data-audio-enabled="participant.audio_enabled ? 'true' : 'false'"
  >
    <MeetAvatar
      size="lg"
      :image="participant.avatar"
      :label="participant.user_name || participant.user_id"
    />

    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-2">
        <span class="truncate text-sm text-ink-gray-8">
          {{ participant.user_name }}
        </span>
        <span v-if="isCurrentUser" class="text-xs text-ink-gray-5">{{ __('(You)') }}</span>
      </div>
    </div>

    <div class="ml-auto flex shrink-0 items-center justify-end gap-1">
      <Badge v-if="isHost" size="sm">{{ __('Host') }}</Badge>
      <Badge v-if="participant.is_guest" size="sm">{{ __('Guest') }}</Badge>
    </div>

    <div class="flex flex-shrink-0 items-center gap-1">
      <Tooltip
        v-if="isHandRaised"
        :text="__('{0} has raised their hand', [participant.user_name || participant.user_id])"
      >
        <div
          class="flex items-center justify-center p-1.5 rounded-6"
          :aria-label="
            __('{0} has raised their hand', [participant.user_name || participant.user_id])
          "
        >
          <div class="rounded-full !bg-[#e54e17] px-1.5 py-1">
            <lucide-hand class="w-3.5 h-3.5 text-white" />
          </div>
        </div>
      </Tooltip>

      <Tooltip :text="participant.video_enabled ? __('Camera on') : __('Camera off')">
        <span class="flex items-center justify-center p-1.5 text-ink-gray-6">
          <MeetCameraIcon v-if="participant.video_enabled" class="size-4" />
          <MeetCameraOffIcon v-else class="size-4" />
        </span>
      </Tooltip>

      <Tooltip :text="participant.audio_enabled ? __('Microphone on') : __('Microphone off')">
        <span class="flex items-center justify-center p-1.5 text-ink-gray-6">
          <MeetMicIcon v-if="participant.audio_enabled" class="size-4" />
          <MeetMicOffIcon v-else class="size-4" />
        </span>
      </Tooltip>

      <div v-if="canControlParticipant" class="relative">
        <Dropdown :options="hostOptions" align="end">
          <template #default>
            <button
              class="flex items-center justify-center rounded-6 p-1.5 text-ink-gray-6 hover:bg-surface-gray-3"
              :aria-label="__('Actions for {0}', [participant.user_name || participant.user_id])"
              :data-testid="`people-participant-actions-${participant.user_id}`"
            >
              <lucide-more-horizontal class="w-4 h-4" />
            </button>
          </template>
        </Dropdown>
      </div>
      <div v-else-if="reserveHostControlSpace" class="w-7 shrink-0" aria-hidden="true" />
    </div>
  </div>
</template>

<script setup lang="ts">
import LucideHand from '~icons/lucide/hand'
import LucideMoreHorizontal from '~icons/lucide/more-horizontal'
import { Badge, Dropdown, Tooltip } from 'frappe-ui'
import { computed } from 'vue'

import { translate as __ } from '@/platform/translation'

import { useMeetingContext } from '../composables/useMeetingContext'
import { useMeetingStage } from '../composables/useMeetingStage'
import MeetCameraIcon from '../icons/MeetCameraIcon.vue'
import MeetCameraOffIcon from '../icons/MeetCameraOffIcon.vue'
import MeetMicIcon from '../icons/MeetMicIcon.vue'
import MeetMicOffIcon from '../icons/MeetMicOffIcon.vue'
import { confirmRemoveParticipant } from '../utils/confirmRemoveParticipant'
import type { Participant } from '../utils/media/ParticipantManager'
import MeetAvatar from './MeetAvatar.vue'

interface Props {
  participant: Participant
  isCurrentUser?: boolean
  isHost?: boolean
  canControlParticipant?: boolean
  reserveHostControlSpace?: boolean
  canPromoteToCohost?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  isCurrentUser: false,
  isHost: false,
  canControlParticipant: false,
  reserveHostControlSpace: false,
  canPromoteToCohost: false,
})

const emit = defineEmits<{
  muteParticipant: [participantId: string]
  kickParticipant: [participantId: string, ban: boolean]
  lowerHand: [participantId: string]
  promoteToCohost: [participantId: string]
}>()

const meetingCtx = useMeetingContext()
const stage = useMeetingStage()
const isHandRaised = computed(() => {
  const hands = stage?.activity?.raisedHands.value ?? meetingCtx?.raiseHandStore?.raisedHands
  return Boolean(hands?.[props.participant.user_id])
})

const confirmRemove = () =>
  confirmRemoveParticipant({
    name: props.participant.user_name,
    canBan: props.participant.is_guest === true,
    remove: (ban) => emit('kickParticipant', props.participant.user_id, ban),
  })

const hostOptions = computed(() => {
  return [
    {
      icon: 'lucide-mic-off -scale-x-100',
      label: __('Mute'),
      condition: () => !!props.participant.audio_enabled,
      onClick: () => emit('muteParticipant', props.participant.user_id),
    },
    {
      icon: 'lucide-hand',
      label: __('Lower hand'),
      condition: () => isHandRaised.value,
      onClick: () => emit('lowerHand', props.participant.user_id),
    },
    {
      icon: 'lucide-user-shield',
      label: __('Promote to co-host'),
      condition: () => props.canPromoteToCohost,
      onClick: () => emit('promoteToCohost', props.participant.user_id),
    },
    {
      icon: 'lucide-user-x',
      label: __('Remove'),
      onClick: confirmRemove,
    },
  ]
})
</script>
