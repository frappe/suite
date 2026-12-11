import type { Router } from 'vue-router'

import type { DatesFirstStart } from '@/apps/calendar/components/DatesFirst/kinds'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import dayjs from '@/apps/calendar/utils/dayjs'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { slideChange } from '@/platform/page-slide'
import { translate as __ } from '@/platform/translation'

/** What the phone's event form page opens on, handed over by the screen that opens it. */
export interface PendingEventForm {
  start: DatesFirstStart
  event?: EditedEvent | null
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
  /** Called once the page has gone, with the event made on it, if one was. */
  onDone?: (created: CreatedEvent | undefined) => void
}

let pending: PendingEventForm | null = null

export const takePendingEventForm = () => {
  const taken = pending
  pending = null
  return taken
}

/** Opens the phone's form page, sliding in from the right as Mail's pages do. */
export const openEventFormPage = (router: Router, form: PendingEventForm) => {
  pending = form
  let failure: Awaited<ReturnType<Router['push']>>
  return slideChange('forward', async () => {
    failure = await router.push('/calendar/new')
  }).then(() => failure)
}

/** The toast action that opens a just-made event in Calendar, on its own day. */
export const viewInCalendar =
  (router: Router) =>
  ({ id, account, date }: CreatedEvent) => ({
    label: __('View in Calendar'),
    onClick: () =>
      void router.push({
        path: `/calendar/account/${encodeURIComponent(account)}/day/${dayjs(date).format('YYYY/M/D')}`,
        query: { event: id },
      }),
  })
