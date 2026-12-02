<template>
  <AdaptiveDialog v-model:open="open" :title="page?.title ?? __('New booking page')" size="2xl">
    <BookingPageForm
      v-if="open"
      :key="`${page?.name ?? 'new'}-${opened}`"
      :page
      :is-phone
      @done="open = false"
    />
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import BookingPageForm from '@/apps/calendar/components/BookingPages/BookingPageForm.vue'
import { useBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

defineProps<{ isPhone: boolean }>()

const { open, page, opened } = useBookingPageForm()
</script>
