import type { SettingsSection, SettingsTab, VisibleSettingsGroup } from '@/shell/settings/settings'

interface FoundSettingsTab {
  readonly tab: SettingsTab
  readonly sections: readonly SettingsSection[]
}

export interface FoundSettingsGroup {
  readonly label: string
  readonly tabs: readonly FoundSettingsTab[]
}

function wordsOf(text: string): string[] {
  return text.toLocaleLowerCase().split(/\s+/).filter(Boolean)
}

function searchable(...texts: Array<string | undefined>): string {
  return texts.join(' ').toLocaleLowerCase()
}

function findIn(
  group: VisibleSettingsGroup,
  tab: SettingsTab,
  words: readonly string[],
): FoundSettingsTab[] {
  const tabText = searchable(group.label, tab.label(), tab.description?.(), tab.keywords?.())
  const sections = (tab.sections ?? []).filter((section) => {
    if (!(section.condition?.() ?? true)) return false
    const name = searchable(section.label(), section.keywords?.())
    const description = searchable(section.description?.())
    function isOwn(word: string) {
      return name.includes(word) || (description.includes(word) && !tabText.includes(word))
    }

    return words.some(isOwn) && words.every((word) => isOwn(word) || tabText.includes(word))
  })
  if (sections.length > 0 || words.every((word) => tabText.includes(word))) {
    return [{ tab, sections }]
  }

  return []
}

export function searchSettings(
  groups: readonly VisibleSettingsGroup[],
  query: string,
): FoundSettingsGroup[] {
  const words = wordsOf(query)
  return groups.flatMap((group) => {
    const tabs = group.tabs.flatMap((tab) => findIn(group, tab, words))
    if (tabs.length === 0) {
      return []
    }

    return [{ label: group.label, tabs }]
  })
}
