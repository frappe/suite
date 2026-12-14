import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, ref } from 'vue'

import CalendarRow from '@/apps/calendar/components/DatesFirst/CalendarRow.vue'
import type { FormCalendarOption } from '@/apps/calendar/components/DatesFirst/formCalendar'

let app: ReturnType<typeof createApp> | undefined
afterEach(() => app?.unmount())

function mount(options: FormCalendarOption[]) {
  const element = document.createElement('div')
  const calendar = ref(options[0]!.value)
  app = createApp({
    render: () =>
      h(CalendarRow, {
        options,
        modelValue: calendar.value,
        'onUpdate:modelValue': (value: string) => (calendar.value = value),
      }),
  })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(element)
  return element
}

const option = (value: string, label: string) =>
  fromPartial<FormCalendarOption>({ value, label, color: 'blue' })

describe('the calendar an event goes in', () => {
  it('is shown, not offered, when there is only one', () => {
    const row = mount([option('work', 'Work')])

    expect(row.textContent).toContain('Work')
    expect(row.querySelector('button, select, [role="combobox"]')).toBeNull()
  })
})
