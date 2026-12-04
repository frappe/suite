<template>
  <AdaptiveDialog v-model:open="open" :title="page?.title" size="2xl">
    <div v-if="page" class="-mx-1 h-[36rem] max-h-[70vh] overflow-y-auto px-1">
      <BookingView
        v-if="booking"
        :booking
        :page="page.name"
        @back="booking = undefined"
        @cancelled="booking = $event"
        @mail="sendMail(booking)"
      />
      <BookingList
        v-else
        :key="page.name"
        v-model:tab="tab"
        :page="page.name"
        @open="booking = $event"
      />
    </div>
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue'

import BookingList from '@/apps/calendar/components/BookingPages/BookingList.vue'
import BookingView from '@/apps/calendar/components/BookingPages/BookingView.vue'
import { useBookingList } from '@/apps/calendar/composables/bookingList'
import { useEmailParticipants } from '@/apps/calendar/composables/useEmailParticipants'
import type { HostedBooking } from '@/apps/calendar/utils/bookingPage'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'

const { open, page } = useBookingList()
const booking = shallowRef<HostedBooking>()
const tab = ref<'upcoming' | 'past'>('upcoming')

const emailPeople = useEmailParticipants({
  closeCard: async () => {
    open.value = false
  },
  isPhone: () => false,
})
const sendMail = (to: HostedBooking) =>
  emailPeople([{ email: to.booker_email, display_name: to.booker_name }])
watch(open, (opened) => {
  if (!opened) return
  booking.value = undefined
  tab.value = 'upcoming'
})
</script>
