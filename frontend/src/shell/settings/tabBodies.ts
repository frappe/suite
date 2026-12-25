import type { AsyncComponentLoader } from 'vue'

import { whenIdle } from '@/platform/idle'
import { handleLoadFailure } from '@/platform/load-failure/handled'
import type { SettingsTab } from '@/shell/settings/settings'

type BodyLoad = ReturnType<AsyncComponentLoader>

const loads = new Map<string, BodyLoad>()

export function loadTabBody(tab: SettingsTab): BodyLoad {
  let load = loads.get(tab.id)
  if (!load) {
    load = tab.body()
    load.catch(() => loads.delete(tab.id))
    loads.set(tab.id, load)
  }
  return load
}

export function preloadTabBodies(tabs: () => readonly SettingsTab[]): void {
  whenIdle(() => {
    for (const tab of tabs()) loadTabBody(tab).catch(handleLoadFailure)
  })
}
