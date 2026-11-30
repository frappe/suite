<template>
  <Dropdown :options="menu" align="end">
    <Button variant="ghost" :tooltip="__('View')" :aria-label="__('View')">
      <template #icon>
        <span class="lucide-settings-2 icon" aria-hidden="true" />
      </template>
    </Button>
  </Dropdown>
</template>

<script setup lang="ts">
import { Button, Dropdown } from 'frappe-ui'
import { computed } from 'vue'

import { api, client } from '@/api'
import { useTabChoiceMenu } from '@/apps/mail/composables/useInboxTabs'
import { userStore } from '@/apps/mail/stores/user'
import { useReadingPane, useToggleReadingPane } from '@/apps/mail/utils/composables'

const { inbox = false } = defineProps<{ inbox?: boolean }>()

const showReadingPane = useReadingPane()
const toggleReadingPane = useToggleReadingPane()
const { rows: tabRows } = useTabChoiceMenu()

const { userResource } = userStore()
const groupedByDate = computed(() => !!userResource.data?.group_by_date)
const groupByDate = (on: boolean) =>
  void client.mutation(api.mail.settings.updatePreferences, {
    group_by_date: on ? 1 : 0,
  })

const menu = computed(() => [
  {
    group: __('Layout'),
    options: [
      {
        label: __('Split view'),
        icon: 'lucide-panel-left',
        switch: true as const,
        switchValue: showReadingPane.value,
        onClick: () => void toggleReadingPane(),
      },
      {
        label: __('Group by date'),
        icon: 'lucide-calendar-days',
        switch: true as const,
        switchValue: groupedByDate.value,
        onClick: (on: boolean) => groupByDate(on),
      },
      ...(inbox ? tabRows.value : []),
    ],
  },
])
</script>
