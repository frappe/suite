import { defineComponent, h } from 'vue'

export * from '../../../node_modules/frappe-ui/experimental/CommandPalette'
export { colorMap as CalendarColorMap } from '../../../node_modules/frappe-ui/experimental/Calendar/calendarUtils'

export const Calendar = defineComponent({
  setup: (_, { expose }) => {
    expose({ setCalendarDate: () => {} })
    return () => h('div')
  },
})
export const calendarDaySpan = () => undefined
