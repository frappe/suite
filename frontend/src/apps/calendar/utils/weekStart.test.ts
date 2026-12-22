import { expect, it } from 'vitest'

import dayjs from '@/apps/calendar/utils/dayjs'
import { startOfWeek, weekdayInitials } from '@/apps/calendar/utils/weekStart'
import { useWorkspace } from '@/platform/workspace'

it('starts every calendar week on the day the workspace picks', () => {
  const wednesday = dayjs('2026-12-16')
  expect(startOfWeek(wednesday).format('YYYY-MM-DD')).toBe('2026-12-13')
  expect(weekdayInitials.value.join('')).toBe('SMTWTFS')

  useWorkspace().setWorkspace({
    workspace_name: '',
    workspace_logo: '',
    first_day_of_the_week: 'Monday',
  })

  expect(startOfWeek(wednesday).format('YYYY-MM-DD')).toBe('2026-12-14')
  expect(weekdayInitials.value.join('')).toBe('MTWTFSS')
})
