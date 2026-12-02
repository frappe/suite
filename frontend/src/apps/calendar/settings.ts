import { defineComponent, h, type Component } from 'vue'

import { isPhoneWidth } from '@/platform/phone-width'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

type BodyModule = { default: Component }

function scoped(load: () => Promise<BodyModule>) {
  return async (): Promise<Component> => {
    const [{ default: Body }, { default: Scope }] = await Promise.all([
      load(),
      import('@/apps/calendar/components/Settings/CalendarSettingsScope.vue'),
    ])
    return defineComponent({
      name: 'CalendarSettingsTab',
      setup: () => () => h(Scope, null, { default: () => h(Body) }),
    })
  }
}

export const calendarSettings = {
  label: () => __('Calendar'),
  area: 'calendar',
  condition: () => useSession().capabilities.value.jmap,
  tabs: [
    {
      id: 'calendar.calendars',
      label: () => __('Calendars'),
      icon: 'lucide-calendar-days',
      body: scoped(() => import('@/apps/calendar/components/Settings/CalendarsSettings.vue')),
      sections: [
        { id: 'my-calendars', label: () => __('My calendars') },
        { id: 'shared-calendars', label: () => __('Shared calendars') },
      ],
    },
    {
      id: 'calendar.invite-addresses',
      label: () => __('Invite addresses'),
      icon: 'lucide-at-sign',
      description: () => __('The addresses you organize and attend events as.'),
      body: scoped(
        () => import('@/apps/calendar/components/Settings/ParticipantIdentitySettings.vue'),
      ),
    },
    {
      id: 'calendar.booking-pages',
      label: () => __('Booking pages'),
      icon: 'lucide-calendar-check',
      description: () => __('Pages where people outside your company pick a free time with you.'),
      keywords: () => __('booking, scheduling, appointments, link'),
      condition: () => isPhoneWidth.value,
      body: scoped(() => import('@/apps/calendar/components/Settings/BookingPagesSettings.vue')),
    },
    {
      id: 'calendar.advanced',
      label: () => __('Advanced'),
      icon: 'lucide-wrench',
      onPhone: false,
      body: scoped(() => import('@/apps/calendar/components/Settings/AdvancedSettings.vue')),
      sections: [
        {
          id: 'import',
          label: () => __('Import'),
          description: () => __('Bring events in from a file.'),
        },
        {
          id: 'export',
          label: () => __('Export'),
          description: () => __('Download a copy of your events.'),
          keywords: () => __('download, backup'),
        },
        {
          id: 'client-setup',
          label: () => __('Calendar client setup'),
          description: () => __('Server details for apps such as Thunderbird or Apple Calendar.'),
          keywords: () => __('CalDAV'),
        },
      ],
    },
  ],
} as const
