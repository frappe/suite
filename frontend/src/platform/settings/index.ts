import { ref, watch, type InjectionKey, type Ref } from 'vue'

import { slideChange } from '@/platform/page-slide'

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface SettingsTabIds {}

export type SettingsTabId = Extract<keyof SettingsTabIds, string>
export type SettingsSectionKey = {
  [Tab in SettingsTabId]: `${Tab}.${SettingsTabIds[Tab] & string}`
}[SettingsTabId]

export const showSettings = ref(false)
export const settingsTab = ref<SettingsTabId | undefined>()

export const settingsSection = ref<string | undefined>()

export const SETTINGS_PHONE_PAGE_EL: InjectionKey<Readonly<Ref<HTMLElement | null>>> =
  Symbol('settings-phone-page-el')

export const SETTINGS_DIALOG_ACTIONS_KEY: InjectionKey<Readonly<Ref<HTMLElement | null>>> =
  Symbol('settings-dialog-actions')

export const SETTINGS_PART_BAR_KEY: InjectionKey<Readonly<Ref<HTMLElement | null>>> =
  Symbol('settings-part-bar')

export function onSettingsSectionAsked(
  section: () => SettingsSectionKey | undefined,
  show: () => void,
): void {
  function answer() {
    const name = section()
    if (name && settingsSection.value === name) {
      settingsSection.value = undefined
      show()
    }
  }

  watch(settingsSection, answer, { immediate: true })
}

export function openSettings<Tab extends SettingsTabId>(
  tab?: Tab,
  section?: SettingsTabIds[Tab] & string,
): void {
  settingsTab.value = tab
  settingsSection.value = undefined
  if (tab && section) {
    settingsSection.value = `${tab}.${section}`
  }

  showSettings.value = true
}

let pageShown: (() => void) | undefined

export function settingsPageShown(): void {
  pageShown?.()
  pageShown = undefined
}

export function openSettingsPage<Tab extends SettingsTabId>(tab: Tab): Promise<void> {
  return slideChange('forward', async () => {
    const shown = new Promise<void>((done) => {
      pageShown?.()
      pageShown = done
      setTimeout(done, 400)
    })
    openSettings(tab)
    await shown
  })
}
