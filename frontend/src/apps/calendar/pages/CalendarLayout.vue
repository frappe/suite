<script setup lang="ts">
import { Button, useKeyboardShortcut } from 'frappe-ui'
import { CalendarPlus } from 'lucide-vue-next'
import { computed, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'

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
const route = useRoute()
const router = useRouter()

followRouteAccount()
provideAreaShortcuts(openShortcuts)
provide('$user', userResource)
provide('$dayjs', dayjs)
useCalendarSocket()

useCalendarBody()

useKeyboardShortcut({
  combo: 'Shift+Slash',
  description: __('View Shortcuts'),
  group: __('Other'),
  enabled: () => !isMobile.value,
  allowInDialog: true,
  handler: () => (showShortcuts.value = !showShortcuts.value),
})

const showNewEventButton = computed(
  () =>
    route.name !== 'calendar-search' &&
    route.name !== 'calendar-profile' &&
    !route.query.event &&
    !route.query.edit &&
    !route.query.new,
)

const openCreate = () => router.replace({ query: { ...route.query, new: '1' } })
</script>

<template>
  <div v-if="isMobile" class="flex h-full min-h-0 flex-col">
    <div class="min-h-0 flex-1"><router-view /></div>
    <Button
      v-if="showNewEventButton"
      variant="solid"
      class="fixed bottom-[calc(var(--suite-phone-nav-height,4rem+env(safe-area-inset-bottom))+1rem)] right-4 z-10 !h-14 !w-14 !rounded-full shadow-lg"
      :aria-label="__('New event')"
      @click="openCreate"
    >
      <template #icon>
        <CalendarPlus class="h-6 w-6" />
      </template>
    </Button>
  </div>
  <router-view v-else />
  <ShortcutsModal v-model:open="showShortcuts" />
</template>
