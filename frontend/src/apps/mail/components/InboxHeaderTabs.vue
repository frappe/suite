<template>
  <Tabs :model-value="active" class="flex h-12 min-w-0 items-stretch" data-testid="inbox-tabs">
    <div
      ref="scroller"
      class="box-content h-full min-w-0 overflow-x-auto pb-px [scrollbar-width:none]"
      :class="fade"
    >
      <TabList
        variant="underline"
        size="md"
        class="h-full w-max overflow-x-clip data-[slot=tab-list]:border-b-0"
      >
        <TabTrigger
          v-for="tab in tabs"
          :key="tab.id"
          :value="tab.id"
          :route="routeFor(tab.id)"
          :icon-left="tab.icon"
          :label="tab.label"
          class="shrink-0 items-center self-stretch"
        >
          <template #suffix>
            <Badge v-if="tab.unread" size="sm">{{ countOf(tab) }}</Badge>
          </template>
        </TabTrigger>
      </TabList>
    </div>
  </Tabs>
</template>

<script setup lang="ts">
import { Badge, TabList, Tabs, TabTrigger } from 'frappe-ui'
import type { RouteLocationRaw } from 'vue-router'

import type { InboxTab, InboxTabId } from '@/apps/mail/composables/useInboxTabs'
import { useOverflowFade } from '@/apps/mail/composables/useOverflowFade'

defineProps<{
  tabs: InboxTab[]
  active: InboxTabId
  routeFor: (tab: InboxTabId) => RouteLocationRaw
}>()

const { scroller, fade } = useOverflowFade()
const countOf = (tab: InboxTab) => (tab.unread > 99 ? '99+' : String(tab.unread))
</script>
