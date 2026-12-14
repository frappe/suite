import type { Router } from 'vue-router'

import { eventDayRoute } from '@/apps/calendar/utils/eventTime'
import type { CreatedEvent } from '@/apps/calendar/utils/newEventDraft'
import { translate as __ } from '@/platform/translation'

export const viewInCalendar =
  (router: Router) =>
  ({ id, account, date }: CreatedEvent) => ({
    label: __('View in Calendar'),
    onClick: () => void router.push(eventDayRoute({ id, start: date }, account)),
  })
