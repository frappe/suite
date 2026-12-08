import { ExternalLink, Link, Pencil, Power, PowerOff, Trash2 } from 'lucide-vue-next'
import { reactive, watch } from 'vue'

import { api, client, useMutation, useQuery } from '@/api'
import { openBookingPageForm } from '@/apps/calendar/composables/bookingPageForm'
import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'
import { confirm, toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

export function useBookingPages() {
  const pages = useQuery(api.calendar.bookingPages.list, {})

  const linkOf = (page: Pick<HostedBookingPage, 'slug'>) =>
    new URL(`/book/${page.slug}`, window.location.origin).href

  async function copyLink(page: Pick<HostedBookingPage, 'slug'>) {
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

  const deletePage = useMutation(api.calendar.bookingPages.delete)
  async function upcomingCount(page: HostedBookingPage): Promise<number> {
    try {
      const bookings = await client.query(api.calendar.bookingPages.bookings, { page: page.name })
      return bookings.filter(
        (booking) => !booking.cancelled && Date.parse(booking.end) > Date.now(),
      ).length
    } catch {
      return 0
    }
  }

  function deleteMessage(upcoming: number) {
    if (!upcoming) return __('Its link will stop working. This cannot be undone.')
    return upcoming === 1
      ? __(
          'Its link will stop working. Its upcoming booking stays on your calendar, and the booker can still cancel it. This cannot be undone.',
        )
      : __(
          'Its link will stop working. Its {0} upcoming bookings stay on your calendar, and their bookers can still cancel them. This cannot be undone.',
          [upcoming],
        )
  }

  async function remove(page: HostedBookingPage): Promise<boolean> {
    const agreed = await confirm({
      title: __('Delete this booking page?'),
      message: deleteMessage(await upcomingCount(page)),
      confirmLabel: __('Delete page'),
      destructive: true,
    })
    if (!agreed) return false
    await deletePage.run({ page: page.name })
    toast.success(__('Booking page deleted'))
    return true
  }

  const openPage = (page: Pick<HostedBookingPage, 'slug'>) =>
    window.open(linkOf(page), '_blank', 'noopener')

  const pageOptions = (page: HostedBookingPage, editing?: { onDeleted: () => void }) => {
    const group = <Option>(name: string, options: Option[]) => ({
      group: name,
      hideLabel: true,
      options,
    })
    return [
      group('page', [
        ...(editing
          ? []
          : [{ label: __('Edit'), icon: Pencil, onClick: () => openBookingPageForm(page) }]),
        { label: __('Copy link'), icon: Link, onClick: () => copyLink(page) },
        { label: __('Open page'), icon: ExternalLink, onClick: () => openPage(page) },
      ]),
      group('state', [
        isOn(page)
          ? { label: __('Turn off'), icon: PowerOff, onClick: () => switchPage(page, false) }
          : { label: __('Turn on'), icon: Power, onClick: () => switchPage(page, true) },
        {
          label: __('Delete'),
          icon: Trash2,
          theme: 'red' as const,
          onClick: async () => {
            if ((await remove(page)) && editing) editing.onDeleted()
          },
        },
      ]),
    ]
  }

  return { pages, isOn, pageOptions, copyLink, openPage }
}
