<template>
  <AdaptiveDialog v-model:open="open" bare size="5xl">
    <BookingPageForm :key="`${page?.name ?? 'new'}-${opened}`" :page :title @done="open = false" />
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import BookingPageForm from '@/apps/calendar/components/BookingPages/BookingPageForm.vue'
import { useBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

const { open, page, opened } = useBookingPageForm()
const title = computed(() => (page.value ? __('Edit booking page') : __('New booking page')))
</script>
