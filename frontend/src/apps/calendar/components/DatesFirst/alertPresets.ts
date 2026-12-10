import dayjs from '@/apps/calendar/utils/dayjs'
import type { FormAlert } from '@/apps/calendar/utils/eventWrite'
import { translate as __ } from '@/platform/translation'

const offset = (number: number, unit: string): FormAlert => ({
  type: 'OffsetTrigger',
  action: 'Display',
  number,
  unit,
  direction: -1,
  relative_to: 'Start',
})
const at9 = (date: string): FormAlert => ({
  type: 'AbsoluteTrigger',
  action: 'Display',
  date,
  time: '09:00',
})

export const alertKey = (item: FormAlert) => JSON.stringify(item)

// Each preset: the alert, its label in a list, and how the closed Options card says it.
export type AlertPreset = [FormAlert, string, string]
export const alertPresets = (isAllDay: boolean, firstDay: string): AlertPreset[] => {
  const day = dayjs(firstDay)
  return isAllDay
    ? [
        [at9(day.format('YYYY-MM-DD')), __('9 am on the day'), __('Alert at 9 am on the day')],
        [
          at9(day.subtract(1, 'day').format('YYYY-MM-DD')),
          __('9 am the day before'),
          __('Alert at 9 am the day before'),
        ],
      ]
    : [
        [offset(0, 'minutes'), __('At the start'), __('Alert at the start')],
        [offset(5, 'minutes'), __('5 min before'), __('Alert 5 min before')],
        [offset(10, 'minutes'), __('10 min before'), __('Alert 10 min before')],
        [offset(30, 'minutes'), __('30 min before'), __('Alert 30 min before')],
        [offset(1, 'hours'), __('1 hour before'), __('Alert 1 hour before')],
        [offset(1, 'days'), __('1 day before'), __('Alert 1 day before')],
      ]
}
