<script setup lang="ts">
import { useKeyboardShortcut } from 'frappe-ui'
import { provide } from 'vue'

import ShortcutsModal from '@/apps/calendar/components/Modals/ShortcutsModal.vue'
import { useCalendarBody } from '@/apps/calendar/composables/useCalendarBody'
import { useShortcuts } from '@/apps/calendar/composables/useShortcuts'
import { followRouteAccount } from '@/apps/calendar/router'
import { useCalendarSocket } from '@/apps/calendar/socket'
import { userStore } from '@/apps/calendar/stores/user'
import dayjs from '@/apps/calendar/utils/dayjs'
import { useScreenSize } from '@/composables/useScreenSize'
import { provideAreaShortcuts } from '@/platform/shortcuts'

/**
 * Calendar route-group layout.
 *
 * The suite shell already provides the top-level chrome, and the platform provides the one
 * FrappeUIProvider, so this layout only:
 *   - provides the calendar-local `$user` (mail/calendar userResource) and `$dayjs`
 *     injections that calendar components depend on,
 *   - holds Calendar's site socket while mounted (event reminders listen on the shell's
 *     connection, see `installEventReminders`),
 *   - switches to the account a navigation names, which `beforeEnter` alone misses,
 *   - registers the app-wide shortcuts and the dialog that lists them,
 *   - renders the nested <router-view>.
 *
 * On a phone the new-event button is the round one over Calendar's bottom bar (CalendarTabBar).
 */
const { isMobile } = useScreenSize()
const { userResource } = userStore()
const { showShortcuts, openShortcuts } = useShortcuts()

followRouteAccount()
provideAreaShortcuts(openShortcuts)
provide('$user', userResource)
provide('$dayjs', dayjs)
useCalendarSocket()

// Mark <body> while calendar is mounted so Calendar's `.icon` helper can reach frappe-ui
// Dropdowns/Dialogs, which teleport to <body> — outside the calendar tree.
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
  <!-- The shell owns the height and the phone's chrome; the views fill the box
	     it hands them. -->
  <div v-if="isMobile" class="flex h-full min-h-0 flex-col">
    <div class="min-h-0 flex-1"><router-view /></div>
  </div>
  <router-view v-else />
  <ShortcutsModal v-model:open="showShortcuts" />
</template>
