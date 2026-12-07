import './index.css'

import { createPinia } from 'pinia'
import { createApp, type App as VueApp } from 'vue'

import App from '@/App.vue'
import { installEventReminders } from '@/apps/calendar'
import { installMailReminders } from '@/apps/mail'
import { clearSlidesUserData } from '@/apps/slides/utils/serviceWorker'
import { initSentry } from '@/boot/sentry'
import { documentTypes } from '@/composition/documentRegistry'
import { watchBuild } from '@/platform/build'
import { DOCUMENT_TYPES_KEY } from '@/platform/contracts'
import { initializeCursor } from '@/platform/cursor'
import { installErrorLog } from '@/platform/error-log'
import { installApiErrorHandler } from '@/platform/server-state'
import { useSession } from '@/platform/session'
import { initializeTheme } from '@/platform/theme'
import { installUserTimeZone } from '@/platform/time-zone'
import { translationPlugin, ready as translationsReady } from '@/platform/translation'
import router, { preloadAvailableAreas, preloadPage } from '@/router'

initializeCursor()
installUserTimeZone()
watchBuild()
installEventReminders({ open: (path) => void router.push(path) })
installMailReminders({ open: (path) => void router.push(path) })

const app = createApp(App)
app.use(translationPlugin)
app.provide(DOCUMENT_TYPES_KEY, documentTypes)

useSession().onLogout(clearSlidesUserData)

import('@/shell/ShellLayout.vue').catch(() => {})
void translationsReady.then(() => preloadPage(window.location.pathname))

void initializeTheme()
await Promise.all([
  initSentry(app, router),
  translationsReady,
  import('@/boot/config').catch((error: unknown) => console.error(error)),
])

installErrorLog(app)
installApiErrorHandler(app)

app.use(createPinia())
app.use(router)

Promise.all([
  router.isReady().catch(() => {}),
  installLegacySprite(app).catch((error: unknown) => console.error(error)),
]).then(() => {
  app.mount('#app')
  preloadAvailableAreas()
})

async function installLegacySprite(target: VueApp) {
  const { spritePlugin } = await import('frappe-ui/experimental')
  target.use(spritePlugin)
}
