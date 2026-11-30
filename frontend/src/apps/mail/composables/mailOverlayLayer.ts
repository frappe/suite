import { providePortalTarget } from 'frappe-ui'
import { onScopeDispose } from 'vue'

import '@/apps/mail/styles.css'

export function provideMailOverlayLayer(): void {
  const overlayLayer = document.createElement('div')
  overlayLayer.className = 'mail-app'
  document.body.append(overlayLayer)
  providePortalTarget(overlayLayer)
  onScopeDispose(() => overlayLayer.remove())
}
