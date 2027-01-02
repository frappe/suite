<script setup lang="ts">
import { Avatar, Badge, Button } from 'frappe-ui'
import { computed } from 'vue'

import { userStore } from '@/apps/calendar/stores/user'
import type { DisplayParticipant } from '@/apps/calendar/types/doctypes'
import { participationStatusDisplay } from '@/apps/calendar/utils'
import type { InviteeStatus } from '@/apps/calendar/utils/availability'
import { extractNameFromEmail } from '@/apps/calendar/utils/format'
import { translate as __ } from '@/platform/translation'

const {
  participants,
  dontShowRemove,
  inviteeStatus = {},
  compact = false,
} = defineProps<{
  participants: DisplayParticipant[]
  dontShowRemove?: boolean
  inviteeStatus?: Record<string, InviteeStatus>
  compact?: boolean
}>()

const STATUS_BADGE = {
  away: { label: __('Away'), theme: 'gray' },
  busy: { label: __('Busy'), theme: 'amber' },
} as const

const statusOf = (participant: { email?: string }) =>
  inviteeStatus[(participant.email ?? '').replace('mailto:', '').toLowerCase()]

defineEmits(['removeParticipant'])

const { participantIdentities } = userStore()
const replied = (participant: { participation_status?: string }) =>
  !!participant.participation_status && participant.participation_status !== 'NEEDS-ACTION'
const replyMark = (status?: string) =>
  status === 'ACCEPTED'
    ? 'bg-surface-green-2 text-ink-green-7'
    : status === 'TENTATIVE'
      ? 'bg-surface-amber-2 text-ink-amber-7'
      : 'bg-surface-red-2 text-ink-red-7'
const replyLabel = (status?: string) =>
  status === 'ACCEPTED' ? __('Accepted') : status === 'TENTATIVE' ? __('Maybe') : __('Declined')

const organizer = computed(() => participants.find((p) => p.isOrganizer)?.email)

const isUserOrganizer = computed(
  () =>
    participantIdentities.data?.some(
      (id) => id.email === organizer.value?.replace('mailto:', ''),
    ) ?? false,
)

const showRemoveParticipant = (participant: DisplayParticipant) =>
  !participant.isOrganizer && (isUserOrganizer.value || participant.isNew) && !dontShowRemove
</script>
<template>
  <div v-for="p in participants" :key="p.email">
    <div
      class="group flex items-center justify-between text-left"
      :class="compact && 'h-9 px-2 [--row-ground:var(--surface-elevation-1)]'"
    >
      <div class="flex min-w-0 items-center space-x-2">
        <span class="relative flex shrink-0">
          <Avatar
            :image="p.user_image ?? undefined"
            :label="p._name || p.email"
            :size="compact ? 'md' : 'lg'"
          />
          <span
            v-if="compact && replied(p)"
            class="absolute -bottom-0.5 -right-0.5 rounded-full p-px ring-[1.5px] ring-[color:var(--row-ground)] transition-shadow"
            :class="replyMark(p.participation_status)"
            :title="replyLabel(p.participation_status)"
            :aria-label="replyLabel(p.participation_status)"
          >
            <span
              :class="participationStatusDisplay(p.participation_status).icon"
              class="size-2"
              aria-hidden="true"
            />
          </span>
        </span>
        <div
          class="flex min-w-0"
          :class="compact ? 'items-center gap-1.5' : 'flex-col space-y-0.5'"
        >
          <div class="flex shrink-0 items-center space-x-1">
            <span class="text-ink-gray-8 text-sm-medium">
              {{ extractNameFromEmail(p._name || p.email) }}
            </span>
            <span v-if="!compact && p.email === organizer" class="text-ink-gray-5 text-xs">
              ({{ __('Organizer') }})
            </span>

            <div
              v-if="!compact && replied(p)"
              class="rounded-full p-px"
              :class="participationStatusDisplay(p.participation_status).class"
            >
              <span
                :class="participationStatusDisplay(p.participation_status).icon"
                class="h-3 w-3"
                aria-hidden="true"
              />
            </div>
            <Badge v-if="!compact && statusOf(p)" v-bind="STATUS_BADGE[statusOf(p)!]" size="sm" />
          </div>
          <span
            v-if="!compact || extractNameFromEmail(p._name || p.email) !== p.email"
            class="text-ink-gray-5"
            :class="compact ? 'min-w-0 truncate text-sm' : 'text-p-sm'"
            :title="compact ? p.email : undefined"
          >
            {{ p.email }}
          </span>
          <Badge
            v-if="compact && p.email === organizer"
            :label="__('Organizer')"
            theme="gray"
            size="sm"
            class="shrink-0"
          />
          <Badge
            v-if="compact && statusOf(p)"
            v-bind="STATUS_BADGE[statusOf(p)!]"
            size="sm"
            class="shrink-0"
          />
        </div>
      </div>

      <button
        v-if="compact && showRemoveParticipant(p)"
        type="button"
        class="-me-1.5 flex size-7 shrink-0 items-center justify-center rounded-4 text-ink-gray-5 opacity-0 transition-colors hover:text-ink-gray-8 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        :aria-label="__('Remove {0}', [p.email])"
        @click="$emit('removeParticipant', p.email)"
      >
        <span class="lucide-x size-4" aria-hidden="true" />
      </button>
      <Button
        v-else-if="showRemoveParticipant(p)"
        variant="ghost"
        icon="lucide-x"
        :aria-label="__('Remove {0}', [p.email])"
        @click="$emit('removeParticipant', p.email)"
      />
    </div>
  </div>
</template>
