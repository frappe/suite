import { h } from 'vue'

import type { TimeChoice } from '@/apps/mail/utils/snoozeTimes'

export interface TimeMenuFooter {
  label: string
  onClick: () => void
  theme?: 'red'
}

export const timeMenuOptions = (
  choices: TimeChoice[],
  pick: (value: string) => void,
  pickOwn: () => void,
  heading?: string,
  footer?: TimeMenuFooter,
) => {
  const rows = choices.map((choice) => ({
    label: choice.label,
    onClick: () => pick(choice.value),
    slots: {
      suffix: () => h('span', { class: 'text-ink-gray-5 ml-6 shrink-0 text-sm' }, choice.display),
    },
  }))
  const options = [...rows, { label: __('Pick a date and time…'), onClick: pickOwn }]
  const times = heading ? [{ group: heading, options }] : options
  return footer ? [...times, { group: '', hideLabel: true, options: [footer] }] : times
}
