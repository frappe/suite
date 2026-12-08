import type { AsyncComponentLoader, InjectionKey } from 'vue'

export interface SettingsSection {
  readonly id: string
  readonly label: () => string
  readonly description?: () => string
  readonly keywords?: () => string
  readonly condition?: () => boolean
}

export interface SettingsTab {
  readonly id: string
  readonly label: () => string
  readonly icon: string
  readonly description?: () => string
  readonly keywords?: () => string
  readonly condition?: () => boolean
  readonly onPhone?: boolean
  readonly body: AsyncComponentLoader
  readonly sections?: readonly SettingsSection[]
}

export interface SettingsGroup {
  readonly label: () => string
  readonly area?: string
  readonly condition?: () => boolean
  readonly tabs: readonly SettingsTab[]
  readonly refresh?: () => Promise<unknown>
}

type TabOf<Group> = Group extends { readonly tabs: readonly (infer Tab)[] } ? Tab : never
type IdOf<Named> = Named extends { readonly id: infer Id extends string } ? Id : never
type SectionOf<Tab> = Tab extends { readonly sections: readonly (infer Section)[] }
  ? Section
  : never

export type SettingsSectionIdsOf<Group> = {
  [Id in IdOf<TabOf<Group>>]: IdOf<SectionOf<Extract<TabOf<Group>, { readonly id: Id }>>>
}

export type { SettingsTabId, SettingsTabIds } from '@/platform/settings'

export const SETTINGS_GROUPS_KEY: InjectionKey<readonly SettingsGroup[]> =
  Symbol('suite-settings-groups')

export interface VisibleSettingsGroup {
  readonly label: string
  readonly area?: string
  readonly tabs: readonly SettingsTab[]
}

export function visibleSettingsGroups(
  groups: readonly SettingsGroup[],
  { phone = false }: { phone?: boolean } = {},
): VisibleSettingsGroup[] {
  return groups
    .flatMap((group) =>
      (group.condition?.() ?? true)
        ? [
            {
              label: group.label(),
              area: group.area,
              tabs: group.tabs.filter(
                (tab) => (tab.condition?.() ?? true) && !(phone && tab.onPhone === false),
              ),
            },
          ]
        : [],
    )
    .filter((group) => group.tabs.length > 0)
}

export function resolveSettingsTab(
  groups: readonly VisibleSettingsGroup[],
  requested: string | undefined,
  area?: string,
): string | undefined {
  const tabs = groups.flatMap((group) => group.tabs)
  const asked = tabs.find((tab) => tab.id === requested)
  const here = groups.find((group) => !!area && group.area === area)?.tabs[0]
  return (asked ?? here ?? tabs[0])?.id
}

export const SETTINGS_PHONE_PAGE = 'app-settings-mobile-page'

export const SETTINGS_PAGE_ACTIONS_ID = 'app-settings-page-actions'
