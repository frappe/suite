<script setup lang="ts">
import { useKeyboardShortcut } from 'frappe-ui'
import { provide } from 'vue'

import BookingListDialog from '@/apps/calendar/components/BookingPages/BookingListDialog.vue'
import BookingPageDialog from '@/apps/calendar/components/BookingPages/BookingPageDialog.vue'
import ShortcutsModal from '@/apps/calendar/components/Modals/ShortcutsModal.vue'
import { useCalendarBody } from '@/apps/calendar/composables/useCalendarBody'
import { useShortcuts } from '@/apps/calendar/composables/useShortcuts'
import { followRouteAccount } from '@/apps/calendar/router'
import { useCalendarSocket } from '@/apps/calendar/socket'
import { userStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import { useScreenSize } from '@/composables/useScreenSize'
import { provideAreaShortcuts } from '@/platform/shortcuts'

const { isMobile } = useScreenSize()
const { userResource } = userStore()
const { showShortcuts, openShortcuts } = useShortcuts()

followRouteAccount()
provideAreaShortcuts(openShortcuts)
provide('$user', userResource)
provide('$dayjs', dayjs)
useCalendarSocket()

useCalendarBody()

useKeyboardShortcut({
  combo: 'Shift+Slash',
  description: __('View shortcuts'),
  group: __('Other'),
  enabled: () => !isMobile.value,
  allowInDialog: true,
  handler: () => (showShortcuts.value = !showShortcuts.value),
})
</script>

<template>
  <div v-if="isMobile" class="flex h-full min-h-0 flex-col">
    <div class="min-h-0 flex-1"><router-view /></div>
  </div>
  <router-view v-else />
  <ShortcutsModal v-model:open="showShortcuts" />
  <BookingPageDialog v-if="!isMobile" />
  <BookingListDialog v-if="!isMobile" />
</template>
