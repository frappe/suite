import { ExternalLink, Link, Pencil, Power, PowerOff } from 'lucide-vue-next'
import { reactive, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { openBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

export function useBookingPages() {
  const pages = useQuery(api.calendar.bookingPages.list, {})

  const linkOf = (page: HostedBookingPage) =>
    new URL(`/book/${page.slug}`, window.location.origin).href

  async function copyLink(page: HostedBookingPage) {
    try {
      await navigator.clipboard.writeText(linkOf(page))
    } catch {
      toast.error(__('Could not copy the link'))
      return
    }
    toast.success(__('Link copied'))
  }

  const switching = reactive(new Map<string, boolean>())
  const isOn = (page: HostedBookingPage) => switching.get(page.name) ?? page.enabled

  const update = useMutation(api.calendar.bookingPages.update)
  async function switchPage(page: HostedBookingPage, on: boolean) {
    switching.set(page.name, on)
    try {
      await update.run({ page: page.name, enabled: on })
    } catch (error) {
      switching.delete(page.name)
      throw error
    }
    toast.success(on ? __('Booking page turned on') : __('Booking page turned off'))
  }
  watch(
    () => pages.data,
    () => switching.clear(),
  )

  const pageOptions = (page: HostedBookingPage) => [
    { label: __('Copy link'), icon: Link, onClick: () => copyLink(page) },
    {
      label: __('Open page'),
      icon: ExternalLink,
      onClick: () => window.open(linkOf(page), '_blank', 'noopener'),
    },
    { label: __('Edit'), icon: Pencil, onClick: () => openBookingPageForm(page) },
    isOn(page)
      ? { label: __('Turn off'), icon: PowerOff, onClick: () => switchPage(page, false) }
      : { label: __('Turn on'), icon: Power, onClick: () => switchPage(page, true) },
  ]

  return { pages, isOn, pageOptions }
}
