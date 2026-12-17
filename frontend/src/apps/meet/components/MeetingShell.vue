<template>
  <div
    class="fixed inset-0 h-[100dvh] flex flex-col overflow-hidden bg-surface-base text-ink-gray-9"
    data-meeting-component
    data-theme="dark"
  >
    <div
      v-if="!hideHeader"
      ref="header"
      class="shrink-0 overflow-hidden transition-[height] duration-500 ease-in-out"
      :class="headerVisible ? 'h-11' : 'h-0'"
      @mouseenter="headerHovered = true"
      @mouseleave="headerHovered = false"
      @focusin="headerFocused = true"
      @focusout="onHeaderFocusOut"
    >
      <MeetingHeader :meeting-id="meetingId" :meeting-title="meetingTitle">
        <template #right>
          <slot name="header" />
          <Button
            v-if="preview"
            size="sm"
            icon-left="lucide-link-2"
            :label="__('Copy link')"
            @click="copyMeetingLink"
          />
          <Button
            v-if="preview && session.status.value === 'guest'"
            variant="ghost"
            size="sm"
            @click="redirectToLogin"
          >
            {{ __('Sign in') }}
          </Button>
        </template>
      </MeetingHeader>
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { ref, useTemplateRef, watch } from 'vue'

import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import { copyMeetingLink, redirectToLogin } from '../utils/meetingLink'
import MeetingHeader from './MeetingHeader.vue'

const session = useSession()
const headerHeld = defineModel<boolean>('headerHeld', { default: false })
const headerHovered = ref(false)
const headerFocused = ref(false)
const header = useTemplateRef<HTMLElement>('header')

const props = withDefaults(
  defineProps<{
    meetingId: string
    meetingTitle: string
    preview: boolean
    hideHeader?: boolean
    headerVisible?: boolean
  }>(),
  { headerVisible: true },
)

watch([headerHovered, headerFocused], ([hovered, focused]) => {
  headerHeld.value = hovered || focused
})

watch([() => props.headerVisible, () => props.hideHeader], ([visible, hidden]) => {
  if (visible && !hidden) return
  headerHovered.value = false
  const active = document.activeElement
  headerFocused.value = !hidden && active instanceof Node && !!header.value?.contains(active)
})

function onHeaderFocusOut(event: FocusEvent) {
  const next = event.relatedTarget
  if (
    next instanceof Node &&
    event.currentTarget instanceof Node &&
    event.currentTarget.contains(next)
  )
    return
  headerFocused.value = false
}
</script>
