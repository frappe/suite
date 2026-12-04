import { ref, shallowRef } from 'vue'

import type { HostedBooking, HostedBookingPage } from '@/apps/calendar/utils/bookingPage'

const open = ref(false)
const page = shallowRef<HostedBookingPage>()
const booking = shallowRef<HostedBooking>()

/** Open a page's bookings, on one booking when given. */
export function openBookingList(shown: HostedBookingPage, at?: HostedBooking) {
  page.value = shown
  booking.value = at
  open.value = true
}

export const useBookingList = () => ({ open, page, booking })
