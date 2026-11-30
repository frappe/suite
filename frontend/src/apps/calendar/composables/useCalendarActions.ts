import { Eye, EyeOff, Pencil, Pin, Trash2 } from 'lucide-vue-next'
import { ref } from 'vue'

import { api, client } from '@/api'
import { userStore } from '@/apps/calendar/stores/user'
import { raiseToast } from '@/apps/calendar/utils'
import { isDeletableCalendar, type CalendarRow } from '@/apps/calendar/utils/calendars'
import { translate as __ } from '@/platform/translation'

/**
 * What can be done to a calendar, for the two places that list them: the sidebar
 * and the Calendars settings tab (the phone's only way in). The caller renders
 * CalendarModal on `showEdit` and DeleteCalendarModal on `showDelete`, both for
 * `selected`.
 */
export const useCalendarActions = () => {
  const store = userStore()

  const selected = ref<CalendarRow>()
  const showEdit = ref(false)
  const showDelete = ref(false)

  const makeDefault = async (calendar: CalendarRow) => {
    await client.mutation(api.calendar.calendars.update, {
      account: calendar.account,
      id: calendar.id,
      default: true,
    })
    raiseToast(__('Default calendar changed'))
  }

  // Shown at once and saved behind: a toggle that waited on the server would feel broken,
  // and one that failed puts the calendar back as it was.
  const toggleVisible = (calendar: CalendarRow) => {
    const visible = calendar.visible ? 0 : 1
    calendar.visible = visible
    if (!calendar.may_write_all) {
      store.sharedVisibility = { ...store.sharedVisibility, [calendar.name]: visible }
      return
    }
    void client
      .mutation(api.calendar.calendars.update, {
        account: calendar.account,
        id: calendar.id,
        visible: !!visible,
      })
      .catch(() => {
        calendar.visible = visible ? 0 : 1
      })
  }

  const create = () => edit(undefined)

  const edit = (calendar?: CalendarRow) => {
    selected.value = calendar
    showEdit.value = true
  }

  // A calendar shared read-only can't be renamed or recoloured, and is no place for new
  // events and invitations to land.
  const canEdit = (calendar: CalendarRow) => !!calendar.may_write_all

  /**
   * A calendar's menu. With `visibility`, Show or Hide follows Edit: for a list whose rows have no
   * other way to it (Settings), where the sidebar's rows toggle it on a tap.
   */
  const menuOptions = (calendar: CalendarRow, { visibility = false } = {}) => [
    {
      label: __('Edit'),
      icon: Pencil,
      condition: () => canEdit(calendar),
      onClick: () => edit(calendar),
    },
    ...(visibility
      ? [
          {
            label: calendar.visible ? __('Hide') : __('Show'),
            icon: calendar.visible ? EyeOff : Eye,
            onClick: () => toggleVisible(calendar),
          },
        ]
      : []),
    {
      label: __('Set as default'),
      icon: Pin,
      condition: () => canEdit(calendar) && !calendar.default,
      onClick: () => makeDefault(calendar),
    },
    {
      label: __('Delete'),
      icon: Trash2,
      theme: 'red' as const,
      condition: () => isDeletableCalendar(calendar),
      onClick: () => {
        selected.value = calendar
        showDelete.value = true
      },
    },
  ]

  // Delete pressed in the edit dialog, which gives way to the question
  function deleteSelected() {
    showEdit.value = false
    showDelete.value = true
  }

  // With nothing to offer, the options button is left out rather than opening an empty menu.
  const hasMenuOptions = (calendar: CalendarRow) =>
    menuOptions(calendar).some((option) => !option.condition || option.condition())

  return {
    selected,
    showEdit,
    showDelete,
    create,
    edit,
    canEdit,
    toggleVisible,
    menuOptions,
    hasMenuOptions,
    deleteSelected,
  }
}
