import { computed, inject, type Ref } from 'vue'

import {
  SETTINGS_GROUPS_KEY,
  visibleSettingsGroups,
  type SettingsGroup,
  type VisibleSettingsGroup,
} from '@/shell/settings/settings'
import { isMobile } from '@/shell/useIsMobile'

export { openSettings, openSettingsPage, settingsTab, showSettings } from '@/platform/settings'

interface UseSettingsGroupsResult {
  groups: Readonly<Ref<VisibleSettingsGroup[]>>
  refresh: () => Promise<void>
}

export function useSettingsGroups(
  all: readonly SettingsGroup[] = inject(SETTINGS_GROUPS_KEY, []),
): UseSettingsGroupsResult {
  const groups = computed(() => visibleSettingsGroups(all, { phone: isMobile.value }))

  async function refresh() {
    await Promise.allSettled(all.map((group) => group.refresh?.()))
  }

  return { groups, refresh }
}
