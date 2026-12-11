import { ref, shallowRef } from 'vue'

import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'

const open = ref(false)
const page = shallowRef<HostedBookingPage>()
const opened = ref(0)

export function openBookingPageForm(editing?: HostedBookingPage) {
  page.value = editing
  opened.value += 1
  open.value = true
}

export const useBookingPageForm = () => ({ open, page, opened })
