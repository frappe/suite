import { h, type FunctionalComponent } from 'vue'

import AppIcon from './AppIcon.vue'
import type { AppIconName } from './glyphs'

export { AppIcon }
export { APP_ICON_NAMES, appFaviconHref, appIconSvg, type AppIconName } from './glyphs'

export function appIcon(name: AppIconName): FunctionalComponent {
  const icon: FunctionalComponent = () => h(AppIcon, { name })
  icon.displayName = `AppIcon(${name})`
  return icon
}
