import { ref, shallowRef } from 'vue'

import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'

const open = ref(false)
const page = shallowRef<HostedBookingPage>()

export function openBookingList(shown: HostedBookingPage) {
  page.value = shown
  open.value = true
}

export const useBookingList = () => ({ open, page })
