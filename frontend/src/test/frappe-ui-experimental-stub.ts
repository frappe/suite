import { defineComponent, h } from 'vue'

// The `frappe-ui` alias in vitest.config.ts also matches `frappe-ui/experimental`, which would
// resolve to a path under the recorder stub. Tests that mount components importing from it
// get this instead, and vi.mock('frappe-ui/experimental', ...) replaces it as needed.
// The palette family is the real one: a palette test drives its listbox, which a stub cannot.
export * from '../../../node_modules/frappe-ui/experimental/CommandPalette'
// The calendar colours are the real ones too: Calendar draws every calendar and event from them.
export { colorMap as CalendarColorMap } from '../../../node_modules/frappe-ui/experimental/Calendar/calendarUtils'

// The calendar view, as a box with what the app drives it by: its date, set from outside.
export const Calendar = defineComponent({
  setup: (_, { expose }) => {
    expose({ setCalendarDate: () => {} })
    return () => h('div')
  },
})
export const calendarDaySpan = () => undefined
