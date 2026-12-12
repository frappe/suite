import type { Router } from 'vue-router'

import type { DatesFirstStart } from '@/apps/calendar/components/DatesFirst/kinds'
import type { EditedEvent } from '@/apps/calendar/components/DatesFirst/useEventUpdate'
import { eventDayRoute } from '@/apps/calendar/utils/eventTime'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { pageHandoff } from '@/platform/page-slide'
import { translate as __ } from '@/platform/translation'

export interface PendingEventForm {
  start: DatesFirstStart
  event?: EditedEvent | null
  askBeforeLeaving?: boolean
  createdAction?: (created: CreatedEvent) => { label: string; onClick: () => void }
  onDone?: (created: CreatedEvent | undefined) => void
}

const handoff = pageHandoff<PendingEventForm>()

export const takePendingEventForm = () => handoff.take() ?? null

export const openEventFormPage = (router: Router, form: PendingEventForm) =>
  handoff.open(router, '/calendar/new', form)

export const viewInCalendar =
  (router: Router) =>
  ({ id, account, date }: CreatedEvent) => ({
    label: __('View in Calendar'),
    onClick: () => void router.push(eventDayRoute({ id, start: date }, account)),
  })
