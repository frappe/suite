<template>
  <!--
    A swipe cannot be taken back once the sheet has flown off, so the sheet offers
    it only while closing needs no question. Otherwise Close asks first.
  -->
  <BottomSheet
    v-if="isMobile"
    :open="open"
    :dismissible="!form?.held"
    @update:open="(to: boolean) => !to && (open = false)"
    @after-leave="emit('afterLeave')"
  >
    <div ref="screen" class="sheet-screen flex min-h-0 flex-1 flex-col">
      <DatesFirstForm
        ref="form"
        touch
        :start
        :event
        :loading
        :ask-before-leaving
        :created-action
        :shown="open"
        @saved="saved"
        @created="(made: CreatedEvent) => emit('created', made)"
        @close="open = false"
      />
    </div>
  </BottomSheet>
  <Dialog
    v-else
    :open="open"
    size="4xl"
    bare
    @update:open="(to: boolean) => (to ? (open = true) : form?.requestClose())"
    @after-leave="emit('afterLeave')"
  >
    <DatesFirstForm
      ref="form"
      :start
      :event
      :loading
      :ask-before-leaving
      :created-action
      :shown="open"
      @saved="saved"
      @created="(made: CreatedEvent) => emit('created', made)"
      @close="open = false"
    />
  </Dialog>
</template>

<script setup lang="ts">
import { BottomSheet, Dialog } from 'frappe-ui'
import { computed, ref, useTemplateRef, watchEffect } from 'vue'

import DatesFirstForm from '@/apps/calendar/components/DatesFirst/DatesFirstForm.vue'
import type { DatesFirstStart } from '@/apps/calendar/components/DatesFirst/kinds'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { useHistoryEntry } from '@/platform/history-entry'
import { useKeyboardInsets } from '@/platform/keyboard-insets'
import { useScreenSize } from '@/platform/phone-width'

const {
  start,
  event = null,
  loading,
  askBeforeLeaving,
  createdAction,
} = defineProps<{
  start: DatesFirstStart
  event?: EditedEvent | null
  loading?: boolean
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
}>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ saved: []; created: [event: CreatedEvent]; afterLeave: [] }>()

const { isMobile } = useScreenSize()
const form = useTemplateRef('form')

const saved = () => {
  emit('saved')
  open.value = false
}

// On the phone Back closes the sheet, asking first as Close does. Kept, it goes
// back on the history, so the next Back asks again.
const asking = ref(false)
useHistoryEntry(
  computed({
    get: () => isMobile.value && open.value && !asking.value,
    set: (to) => {
      if (!to) void closeFromBack()
    },
  }),
)
async function closeFromBack() {
  asking.value = true
  try {
    if ((await form.value?.canLeave()) ?? true) open.value = false
  } finally {
    asking.value = false
  }
}

// iOS keeps the page its full height under the keyboard, so the sheet is fitted
// to what is still visible above it. The rule that reads these is in index.css.
const { height: visibleHeight, bottom: keyboardHeight } = useKeyboardInsets()
const screen = useTemplateRef<HTMLElement>('screen')
const sheet = () => screen.value?.closest<HTMLElement>('[data-slot="content"]')
watchEffect(() => {
  sheet()?.style.setProperty('--sheet-screen-bottom', `${keyboardHeight.value}px`)
  sheet()?.style.setProperty('--sheet-screen-height', `${visibleHeight.value}px`)
})

// A swipe takes the keyboard down as it starts, as native sheets do. Otherwise
// Android, which shrinks the page for the keyboard, shows the calendar squashed
// behind the sheet as it goes. frappe-ui has no drag event, so this watches the
// offset it writes while the sheet follows the finger (0px is the spring back).
watchEffect((onCleanup) => {
  const surface = sheet()
  if (!surface) return
  const observer = new MutationObserver(() => {
    if (!/translateY\((?!0px\))/.test(surface.style.transform)) return
    const focused = document.activeElement
    if (focused instanceof HTMLElement && surface.contains(focused)) focused.blur()
  })
  observer.observe(surface, { attributes: true, attributeFilter: ['style'] })
  onCleanup(() => observer.disconnect())
})
</script>
