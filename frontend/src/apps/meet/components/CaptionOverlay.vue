<template>
  <Transition
    leave-active-class="transition-all duration-200 ease-in"
    leave-from-class="opacity-100 translate-y-0"
    leave-to-class="opacity-0 translate-y-2"
  >
    <div
      v-show="isCaptionsEnabled && lines.length > 0"
      data-testid="caption-overlay"
      class="pointer-events-none z-[40] flex shrink-0 justify-center px-3 pb-2 pt-1 sm:px-6"
    >
      <div
        class="pointer-events-auto relative max-h-[min(20vh,12rem)] w-full max-w-[min(92vw,56rem)] overflow-hidden rounded-6"
      >
        <div
          v-show="canScrollUp"
          class="pointer-events-none absolute inset-x-0 top-0 z-10 h-8 bg-gradient-to-b from-surface-base via-surface-base/55 to-transparent"
        />
        <div
          ref="scrollContainer"
          class="caption-scrollbar-hidden flex max-h-[min(20vh,12rem)] flex-col items-start gap-1 overflow-y-auto overscroll-contain px-1 py-1"
          @scroll="updateScrollShadows"
        >
          <div
            v-for="line in visibleLines"
            :key="line.id"
            data-testid="caption-line"
            :data-caption-id="line.id"
            :data-participant-id="line.participantId"
            :data-participant-name="line.participantName"
            :data-is-final="String(!!line.isFinal)"
            :class="[
              'flex max-w-full items-start gap-2 rounded-5 px-3 py-1.5 text-left text-sm font-medium leading-snug text-white shadow-lg sm:text-base',
              { 'opacity-60 italic': line.text === '...' },
            ]"
            style="
              background-color: rgba(0, 0, 0, 0.65);
              text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
              overflow-wrap: anywhere;
            "
          >
            <Avatar
              size="sm"
              :image="line.avatar"
              :label="line.participantName"
              class="mt-0.5 shrink-0 ring-1 ring-white/20"
            />
            <div class="min-w-0">
              <div
                data-testid="caption-speaker"
                class="text-xs font-semibold leading-tight text-white/75"
              >
                {{ line.participantName }}
              </div>
              <div data-testid="caption-text">{{ line.text }}</div>
            </div>
          </div>
        </div>
        <div
          v-show="canScrollDown"
          class="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-8 bg-gradient-to-t from-surface-base via-surface-base/55 to-transparent"
        />
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
import { Avatar } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

interface CaptionLine {
  id: string
  participantId: string
  participantName: string
  text: string
  isFinal?: boolean
}

interface CaptionParticipant {
  user_name?: string
  full_name?: string
  avatar?: string
}

interface CaptionCurrentUser {
  user_id?: string
  full_name?: string
  name?: string
  avatar?: string
}

const props = withDefaults(
  defineProps<{
    isCaptionsEnabled?: boolean
    lines?: CaptionLine[]
    participants?: Record<string, CaptionParticipant>
    currentUser?: CaptionCurrentUser | null
  }>(),
  {
    lines: () => [],
    participants: () => ({}),
    currentUser: null,
  },
)

const getParticipant = (participantId: string) => {
  if (props.currentUser?.user_id === participantId) {
    return {
      name: props.currentUser.full_name || props.currentUser.name || __('You'),
      avatar: props.currentUser.avatar || '',
    }
  }

  const participant = props.participants?.[participantId]
  return {
    name: participant?.user_name || participant?.full_name || '',
    avatar: participant?.avatar || '',
  }
}

const scrollContainer = ref<HTMLElement | null>(null)
const canScrollUp = ref(false)
const canScrollDown = ref(false)

const visibleLines = computed(() =>
  props.lines.map((line) => {
    const participant = getParticipant(line.participantId)
    return {
      ...line,
      participantName: participant.name || line.participantName,
      avatar: participant.avatar,
    }
  }),
)

const updateScrollShadows = () => {
  const el = scrollContainer.value
  if (!el) return
  canScrollUp.value = el.scrollTop > 1
  canScrollDown.value = el.scrollTop + el.clientHeight < el.scrollHeight - 1
}

watch(
  visibleLines,
  () => {
    const stickToBottom = !canScrollDown.value
    nextTick(() => {
      const el = scrollContainer.value
      if (el && stickToBottom) el.scrollTop = el.scrollHeight
      updateScrollShadows()
    })
  },
  { immediate: true },
)
</script>

<style scoped>
.caption-scrollbar-hidden {
  scrollbar-width: none;
}

.caption-scrollbar-hidden::-webkit-scrollbar {
  display: none;
}
</style>
