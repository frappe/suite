import { calendarSettings } from '@/apps/calendar'
import { driveSettings } from '@/apps/drive'
import { mailSettings } from '@/apps/mail'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { accountSettings } from '@/shell/settings/accountSettings'
import type { SettingsGroup, SettingsSectionIdsOf } from '@/shell/settings/settings'

const [profile, preferences] = accountSettings.tabs
profile.id satisfies 'account.profile'
preferences.id satisfies 'account.preferences'
const account = {
  ...accountSettings,
  tabs: [
    {
      ...profile,
      body: () => import('@/composition/ProfileSettings.vue'),
      sections: [
        ...profile.sections,
        {
          id: 'frappe-account',
          label: () => __('ERPNext account'),
          keywords: () => __('frappe, hr, holidays, leave, connect'),
          condition: () => !!useSession().capabilities.value.frappeAccount,
        },
        {
          id: 'sessions',
          label: () => __('Active sessions'),
          keywords: () => __('sessions, devices, sign out, security'),
        },
      ],
    },
    {
      ...preferences,
      body: () => import('@/composition/PreferencesSettings.vue'),
      sections: [
        ...preferences.sections,
        { id: 'mail-locale', label: () => __('Mail locale') },
        { id: 'mail-time-zone', label: () => __('Mail time zone') },
      ],
    },
    {
      id: 'account.security',
      label: () => __('Security'),
      icon: 'lucide-shield-check',
      keywords: () => __('2fa, mfa, passkey, security key, totp, authenticator, recovery'),
      body: () => import('@/composition/SecuritySettings.vue'),
      sections: [
        { id: 'passkeys', label: () => __('Passkeys and security keys') },
        { id: 'two-factor', label: () => __('Two-factor authentication') },
      ],
    },
    {
      id: 'account.storage',
      label: () => __('Storage'),
      icon: 'lucide-chart-pie',
      keywords: () => __('quota, space, disk'),
      body: () => import('@/composition/StorageSettings.vue'),
      sections: [
        { id: 'drive', label: () => __('Drive storage') },
        { id: 'mail', label: () => __('Mail storage') },
      ],
    },
  ],
} as const

export const settingsGroups = [
  account,
  driveSettings,
  mailSettings,
  calendarSettings,
] as const satisfies readonly SettingsGroup[]

type CompositionSectionIds = SettingsSectionIdsOf<(typeof settingsGroups)[number]>

declare module '@/platform/settings' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface SettingsTabIds extends CompositionSectionIds {}
}
