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
      icon: 'lucide-key-round',
      keywords: () => __('2fa, mfa, passkey, security key, totp, authenticator, recovery'),
      body: () => import('@/composition/SecuritySettings.vue'),
      sections: [
        { id: 'passkeys', label: () => __('Passkeys') },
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
    {
      id: 'account.import-export',
      label: () => __('Import and export'),
      icon: 'lucide-arrow-down-up',
      condition: () => useSession().capabilities.value.jmap,
      onPhone: false,
      body: () => import('@/composition/ImportExportSettings.vue'),
      sections: [
        {
          id: 'import',
          label: () => __('Import from another account'),
          description: () =>
            __(
              'Copy your mail, calendars, contacts and filters from another account, or from a Maildir or Google Takeout archive.',
            ),
          keywords: () =>
            __(
              'migrate, move, imap, caldav, carddav, sieve, maildir, takeout, google, app password',
            ),
        },
        {
          id: 'export',
          label: () => __('Export'),
          description: () =>
            __('Download a copy of your mail, calendars, contacts and filters as a .zip file.'),
          keywords: () => __('download, backup, events, maildir, mbox, ics, vcf, sieve, zip'),
        },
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
