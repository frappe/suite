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
        @show="showInCalendar(booking)"
      />
      <BookingList
        v-else
        :key="page.name"
        v-model:tab="tab"
        :page="page.name"
        @open="booking = $event"
        @edit="editPage"
      />
    </div>
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import BookingList from '@/apps/calendar/components/BookingPages/BookingList.vue'
import BookingView from '@/apps/calendar/components/BookingPages/BookingView.vue'
import { useBookingList } from '@/apps/calendar/composables/bookingList'
import { openBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import { useEmailParticipants } from '@/apps/calendar/composables/useEmailParticipants'
import type { HostedBooking } from '@/apps/calendar/utils/bookingPage'
import dayjs from '@/apps/calendar/utils/dayjs'
import { isViewRoute } from '@/apps/calendar/utils/mobileView'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { userTimeZone } from '@/platform/time-zone'

const { open, page, booking } = useBookingList()
const tab = ref<'upcoming' | 'past' | 'cancelled'>('upcoming')

const emailPeople = useEmailParticipants({
  closeCard: async () => {
    open.value = false
  },
  isPhone: () => false,
})
const sendMail = (to: HostedBooking) =>
  emailPeople([{ email: to.booker_email, display_name: to.booker_name }])
watch(open, (opened) => {
  if (opened) tab.value = 'upcoming'
})

function editPage() {
  const editing = page.value
  open.value = false
  if (editing) openBookingPageForm(editing)
}

const route = useRoute()
const router = useRouter()
function showInCalendar(shown: HostedBooking) {
  if (!shown.event_id) return
  const start = dayjs(shown.start).tz(userTimeZone())
  open.value = false
  void router.push({
    name: isViewRoute(route.name) ? route.name : 'calendar-month',
    params: {
      accountId: route.params.accountId,
      year: start.year(),
      month: start.month() + 1,
      day: start.date(),
    },
    query: { event: shown.event_id, account: shown.account ?? undefined },
  })
}
</script>
