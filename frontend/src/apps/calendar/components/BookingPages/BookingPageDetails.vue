<template>
  <AdaptiveDialog v-model:open="open" :title="page?.enabled ? page.title : undefined">
    <div v-if="page" class="text-ink-gray-8 flex flex-col gap-4">
      <h2
        v-if="!page.enabled"
        class="text-3xl-semibold text-ink-gray-9 flex items-center justify-center gap-2 pb-1 text-center"
      >
        <span class="min-w-0 truncate">{{ page.title }}</span>
        <Badge :label="__('Off')" class="shrink-0" />
      </h2>
      <p v-if="page.description" class="text-p-base text-ink-gray-7">{{ page.description }}</p>

      <SectionCard icon="lucide-calendar-check" :title="__('Booking rules')">
        <dl class="flex flex-col px-3.5 py-1.5">
          <div v-for="row in rules" :key="row.label" class="flex h-9 items-center gap-3">
            <span :class="[row.icon, 'text-ink-gray-5 size-4 shrink-0']" aria-hidden="true" />
            <dt class="text-ink-gray-7 leading-tighter min-w-0 flex-1 truncate text-base">
              {{ row.label }}
            </dt>
            <dd class="leading-tighter shrink-0 text-base">{{ row.value }}</dd>
          </div>
        </dl>
      </SectionCard>

      <SectionCard icon="lucide-calendar-clock" :title="__('Weekly hours')">
        <template #actions>
          <span class="text-ink-gray-7 leading-tighter min-w-0 truncate text-base">
            {{ page.time_zone }}
          </span>
        </template>
        <dl class="flex flex-col px-3.5 py-1.5">
          <div v-for="run in hours" :key="run.days" class="flex h-9 items-center gap-3">
            <dt class="text-ink-gray-7 leading-tighter min-w-0 flex-1 truncate text-base">
              {{ run.days }}
            </dt>
            <dd class="leading-tighter shrink-0 text-base">{{ run.hours }}</dd>
          </div>
          <div v-if="!hours.length" class="text-ink-gray-5 flex h-9 items-center text-base">
            {{ __('No hours') }}
          </div>
        </dl>
      </SectionCard>
    </div>

    <template #actions>
      <Button
        v-if="page"
        size="lg"
        :class="PHONE_ACTION"
        variant="solid"
        class="w-full"
        icon-left="lucide-link"
        :label="__('Copy link')"
        @click="copyLink(page)"
      />
      <Button
        v-if="page"
        size="lg"
        :class="PHONE_ACTION"
        class="w-full"
        icon-left="lucide-external-link"
        :label="__('Open page')"
        @click="openPage(page)"
      />
    </template>
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { Badge, Button } from 'frappe-ui'
import { computed } from 'vue'

import SectionCard from '@/apps/calendar/components/SectionCard.vue'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import {
  draftOf,
  horizonLabel,
  intervalLabel,
  minutesLabel,
  weeklyHoursSummary,
  type HostedBookingPage,
} from '@/apps/calendar/utils/bookingPage'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { PHONE_ACTION } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

const { page } = defineProps<{ page?: HostedBookingPage }>()
const open = defineModel<boolean>('open', { required: true })

const { copyLink, openPage } = useBookingPages()

const rules = computed(() =>
  page
    ? [
        { label: __('Length'), icon: 'lucide-clock', value: minutesLabel(page.length) },
        {
          label: __('Start times'),
          icon: 'lucide-list-ordered',
          value: intervalLabel(page.slot_interval),
        },
        { label: __('Buffer'), icon: 'lucide-coffee', value: minutesLabel(page.buffer) },
        {
          label: __('Minimum notice'),
          icon: 'lucide-hourglass',
          value: minutesLabel(page.minimum_notice),
        },
        {
          label: __('Bookable within'),
          icon: 'lucide-calendar-range',
          value: horizonLabel(page.days_ahead),
        },
      ]
    : [],
)

const hours = computed(() => (page ? weeklyHoursSummary(draftOf(page).hours) : []))
</script>
