<template>
  <div class="flex h-full min-h-0 flex-col">
    <PageHeader>
      <div class="flex w-full items-center justify-between gap-3">
        <h1 class="min-w-0 truncate">
          <PageHeaderTitle :title="__('Notifications')" />
        </h1>
        <Button
          :disabled="unread === 0"
          :label="__('Mark all read')"
          :loading="markingAll"
          :variant="isMobile ? 'ghost' : 'subtle'"
          @click="markAllRead"
        />
      </div>
    </PageHeader>

    <div class="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col md:px-5 md:py-4">
      <NotificationsList enabled />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, PageHeader, PageHeaderTitle } from 'frappe-ui'

import NotificationsList from '@/composition/notifications/NotificationsList.vue'
import { useUnreadNotifications } from '@/composition/notifications/unread'
import { translate as __ } from '@/platform/translation'
import { isMobile } from '@/shell/useIsMobile'

const { unread, markAllRead, markingAll } = useUnreadNotifications()
</script>
