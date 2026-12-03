<template>
  <AdaptiveDialog
    v-model:open="open"
    :title="isPhone ? title : undefined"
    :bare="!isPhone"
    size="5xl"
  >
    <BookingPageForm
      v-if="open"
      :key="`${page?.name ?? 'new'}-${opened}`"
      :page
      :title
      :is-phone
      @done="open = false"
    />
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'

import BookingPageForm from '@/apps/calendar/components/BookingPages/BookingPageForm.vue'
import { useBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { translate as __ } from '@/platform/translation'

defineProps<{ isPhone: boolean }>()

const { open, page, opened } = useBookingPageForm()
const title = computed(() => (page.value ? __('Edit booking page') : __('New booking page')))
</script>
