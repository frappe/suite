import { describe, expect, it, vi } from 'vitest'

import type { MailSettingsTabId } from '@/apps/mail'
import { settingsGroups } from '@/composition/settings'
import type { openSettings } from '@/platform/settings'
import { visibleSettingsGroups, type SettingsTabId } from '@/shell/settings/settings'

const capabilities = vi.hoisted(() => ({ value: { jmap: true } }))
vi.mock('@/platform/session', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/platform/session')>()
  return { ...original, useSession: () => ({ ...original.useSession(), capabilities }) }
})

type SectionOf<Tab extends SettingsTabId> = NonNullable<Parameters<typeof openSettings<Tab>>[1]>

describe('settings tab ids', () => {
  it("Mail's own Settings opener takes only Mail tab ids", () => {
    const inbox: MailSettingsTabId = 'mail.inbox'
    const shared: SettingsTabId = inbox
    // @ts-expect-error A misspelled Mail tab id fails the type check.
    const typo: MailSettingsTabId = 'mail.inbx'
    // @ts-expect-error Another product's tab is not a Mail tab.
    const other: MailSettingsTabId = 'account.storage'
    expect([shared, typo, other]).toHaveLength(3)
  })
  it('a section is opened only on the tab that has it', () => {
    const own: SectionOf<'account.import-export'> = 'import'
    // @ts-expect-error A misspelled section fails the type check
    const typo: SectionOf<'account.import-export'> = 'imprt'
    // @ts-expect-error A section of another tab is not this tab's
    const other: SectionOf<'mail.sending'> = 'import'
    expect([own, typo, other]).toHaveLength(3)
  })
})

describe('the Account tabs', () => {
  const accountTabs = (options?: { phone: boolean }) =>
    visibleSettingsGroups(settingsGroups, options)
      .find((group) => group.label === 'Account')
      ?.tabs.map((tab) => tab.id)

  it('end with Import and export for someone who has mail, on a computer only', () => {
    capabilities.value = { jmap: true }
    expect(accountTabs()).toEqual([
      'account.profile',
      'account.preferences',
      'account.security',
      'account.storage',
      'account.import-export',
    ])
    expect(accountTabs({ phone: true })).not.toContain('account.import-export')
  })
  it('leave Import and export out for someone without mail', () => {
    capabilities.value = { jmap: false }
    expect(accountTabs()).toEqual([
      'account.profile',
      'account.preferences',
      'account.security',
      'account.storage',
    ])
  })
})
