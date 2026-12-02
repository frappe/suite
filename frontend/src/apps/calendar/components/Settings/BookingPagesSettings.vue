<template>
  <SettingsPage
    :title="__('Booking pages')"
    :description="__('Pages where people outside your company pick a free time with you.')"
  >
    <template #actions>
      <Button
        icon-left="lucide-plus"
        :label="__('New')"
        variant="ghost"
        size="md"
        @click="openBookingPageForm()"
      />
    </template>

    <div v-if="pages.data?.length">
      <SettingsListRow
        v-for="page in pages.data"
        :key="page.name"
        :title="page.title"
        :options="pageOptions(page)"
      >
        <span class="flex min-w-0 flex-1 items-center gap-3 py-2.5">
          <span class="flex min-w-0 flex-1 flex-col gap-0.5 text-base">
            <span class="truncate" :class="isOn(page) ? 'text-ink-gray-8' : 'text-ink-gray-5'">
              {{ page.title }}
            </span>
            <span class="text-ink-gray-5 truncate text-sm">
              {{ __('{0} · /book/{1}', [minutesLabel(page.length), page.slug]) }}
            </span>
          </span>
          <span v-if="!isOn(page)" class="text-ink-gray-5 shrink-0 text-sm">{{ __('Off') }}</span>
        </span>
      </SettingsListRow>
    </div>
    <SettingsEmptyList
      v-else-if="pages.data"
      :title="__('No booking pages yet')"
      :description="
        __(
          'A booking page lets people outside your company pick a free time with you. Create one to share its link.',
        )
      "
    >
      <Button
        class="mt-2"
        icon-left="lucide-plus"
        :label="__('New booking page')"
        size="md"
        @click="openBookingPageForm()"
      />
    </SettingsEmptyList>
  </SettingsPage>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'

import { openBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import { minutesLabel } from '@/apps/calendar/utils/bookingPage'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import { translate as __ } from '@/platform/translation'

const { pages, isOn, pageOptions } = useBookingPages()
</script>
