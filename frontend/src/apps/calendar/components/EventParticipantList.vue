<script setup lang="ts">
import { Avatar, Badge, Button } from 'frappe-ui'
import { computed } from 'vue'

import { userStore } from '@/apps/calendar/stores/user'
import { participationStatusDisplay } from '@/apps/calendar/utils'
import type { InviteeStatus } from '@/apps/calendar/utils/availability'
import { extractNameFromEmail } from '@/apps/calendar/utils/format'

const {
  participants,
  dontShowRemove,
  inviteeStatus = {},
} = defineProps<{
  participants: any[]
  dontShowRemove?: boolean
  inviteeStatus?: Record<string, InviteeStatus>
}>()

const statusOf = (participant: { email?: string }) =>
  inviteeStatus[(participant.email ?? '').replace('mailto:', '').toLowerCase()]

defineEmits(['removeParticipant'])

const { participantIdentities } = userStore()

const organizer = computed(() => participants.find((p) => p.isOrganizer)?.email)

const isUserOrganizer = computed(
  () =>
    participantIdentities.data?.some(
      (id) => id.email === organizer.value?.replace('mailto:', ''),
    ) ?? false,
)

const showRemoveParticipant = (participant: any) =>
  !participant.isOrganizer && (isUserOrganizer.value || participant.isNew) && !dontShowRemove
</script>
<template>
  <div v-for="p in participants" :key="p.email">
    <div class="flex items-center justify-between text-left">
      <div class="flex items-center space-x-2">
        <Avatar :image="p.user_image" :label="p._name || p.email" size="lg" />
        <div class="flex flex-col space-y-0.5">
          <div class="flex items-center space-x-1">
            <span class="text-ink-gray-8 text-sm-medium">
              {{ extractNameFromEmail(p._name || p.email) }}
            </span>
            <span v-if="p.email === organizer" class="text-ink-gray-5 text-xs">
              ({{ __('Organizer') }})
            </span>

            <div
              v-if="p.participation_status && p.participation_status !== 'NEEDS-ACTION'"
              class="rounded-full p-px"
              :class="participationStatusDisplay(p.participation_status).class"
            >
              <component
                :is="participationStatusDisplay(p.participation_status).icon"
                class="h-3 w-3"
              />
            </div>
            <Badge v-if="statusOf(p) === 'away'" :label="__('Away')" theme="gray" size="sm" />
            <Badge v-else-if="statusOf(p)" :label="__('Busy')" theme="amber" size="sm" />
          </div>
          <span class="text-ink-gray-5 text-p-sm">{{ p.email }}</span>
        </div>
      </div>

      <Button
        v-if="showRemoveParticipant(p)"
        variant="ghost"
        icon="lucide-x"
        @click="$emit('removeParticipant', p.email)"
      />
    </div>
  </div>
</template>
