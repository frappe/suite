import dayjs from '@/apps/calendar/utils/dayjs'
import { morningAlert, offsetAlert, type FormAlert } from '@/apps/calendar/utils/eventWrite'
import { translate as __ } from '@/platform/translation'

export const alertKey = (item: FormAlert) => JSON.stringify(item)

export type AlertPreset = [FormAlert, string, string]
export const alertPresets = (isAllDay: boolean, firstDay: string): AlertPreset[] => {
  const day = dayjs(firstDay)
  return isAllDay
    ? [
        [
          morningAlert(day.format('YYYY-MM-DD')),
          __('9 am on the day'),
          __('Alert at 9 am on the day'),
        ],
        [
          morningAlert(day.subtract(1, 'day').format('YYYY-MM-DD')),
          __('9 am the day before'),
          __('Alert at 9 am the day before'),
        ],
      ]
    : [
        [offsetAlert(0, 'minutes'), __('At the start'), __('Alert at the start')],
        [offsetAlert(5, 'minutes'), __('5 min before'), __('Alert 5 min before')],
        [offsetAlert(10, 'minutes'), __('10 min before'), __('Alert 10 min before')],
        [offsetAlert(30, 'minutes'), __('30 min before'), __('Alert 30 min before')],
        [offsetAlert(1, 'hours'), __('1 hour before'), __('Alert 1 hour before')],
        [offsetAlert(1, 'days'), __('1 day before'), __('Alert 1 day before')],
      ]
}

/**
 * The preset's own words for an alert, short as a chip says it or long as a summary does, or
 * undefined when the alert is not one of the presets.
 * @param presets the presets the alert may be one of
 * @param item the alert
 * @param long whether to give the long words
 */
export const presetLabel = (presets: AlertPreset[], item: FormAlert, long = false) =>
  presets.find(([preset]) => alertKey(preset) === alertKey(item))?.[long ? 2 : 1]
