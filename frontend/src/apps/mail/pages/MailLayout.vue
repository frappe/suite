<template>
  <MailServerUnavailableView v-if="mailServerUnavailable" class="mail-app mail-app-root" />
  <component :is="Layout" v-else class="mail-app mail-app-root">
    <router-view />
  </component>
  <ShortcutsModal v-model:open="showShortcuts" />
  <OldMailDialog v-if="!mailServerUnavailable" />
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, onMounted, onScopeDispose, onUnmounted, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import DefaultLayout from '@/apps/mail/components/DefaultLayout.vue'
import { warmReplyEditor } from '@/apps/mail/components/lazyComposeEditor'
import MailServerUnavailableView from '@/apps/mail/components/MailServerUnavailableView.vue'
import ShortcutsModal from '@/apps/mail/components/Modals/ShortcutsModal.vue'
import OldMailDialog from '@/apps/mail/components/Screener/OldMailDialog.vue'
import { provideMailOverlayLayer } from '@/apps/mail/composables/mailOverlayLayer'
import { provideChangeSync, useChangeSync } from '@/apps/mail/composables/useChangeSync'
import { useFollowOpenFolder } from '@/apps/mail/composables/useFollowOpenFolder'
import { isMailRoute } from '@/apps/mail/router'
import { initSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import { shouldIgnoreKeypress } from '@/apps/mail/utils'
import { useSettings, useShortcuts, useUndo } from '@/apps/mail/utils/composables'
import dayjs from '@/apps/mail/utils/dayjs'
import { useGoToShortcuts } from '@/apps/mail/utils/goToShortcuts'
import { useGPrefix } from '@/apps/mail/utils/listNavigation'
import { closeReadElsewhere } from '@/apps/mail/utils/threadNotifications'
import { mailServerUnavailable } from '@/boot/config'
import { useScreenSize } from '@/platform/phone-width'
import { provideAreaShortcuts } from '@/platform/shortcuts'
import { useRootStore } from '@/stores/root'

import '@/apps/mail/styles.css'

const { userResource } = userStore()
const router = useRouter()
const route = useRoute()

provideMailOverlayLayer()
const { isMobile } = useScreenSize()
onMounted(() => warmReplyEditor(isMobile))

const { showShortcuts, openShortcuts } = useShortcuts()
provideAreaShortcuts(openShortcuts)
const gPrefix = useGPrefix()

const goTo = useGoToShortcuts()

const { undo } = useUndo()

const handleGlobalShortcuts = (e: KeyboardEvent) => {
  if (!isMailRoute(route)) return
  if (!e.key) return

  const key = e.key.toLowerCase()

  if ((e.metaKey || e.ctrlKey) && key === 'z' && !shouldIgnoreKeypress(e, true)) {
    e.preventDefault()
    gPrefix.disarm()
    return undo()
  }

  if (shouldIgnoreKeypress(e)) return

  if (e.key === '?') {
    e.preventDefault()
    showShortcuts.value = true
    return
  }

  if (gPrefix.armed.value) {
    const destination = goTo(key)
    gPrefix.disarm()
    if (!destination) return
    e.preventDefault()
    router.push(destination)
    return
  }

  if (key === 'g') gPrefix.press(e.shiftKey)
}
const { openSettings } = useSettings()

const unregisterPaletteGroups = useRootStore().registerPaletteGroups('mail-layout', () =>
  mailServerUnavailable.value
    ? []
    : [
        {
          commands: [
            {
              id: 'mail-settings',
              label: 'Settings',
              shortcut: 'Mod+Shift+Comma',
              enterHint: 'open settings',
              icon: 'lucide-settings',
              run: () => openSettings('mail.general'),
            },
          ],
        },
      ],
)
onScopeDispose(unregisterPaletteGroups)

provide('$user', userResource)
provide('$dayjs', dayjs)
const socket = initSocket()
provide('$socket', socket)
onScopeDispose(() => socket.disconnect())
provideChangeSync(useChangeSync(socket, () => mailServerUnavailable.value))
const closeReadOnReturn = () => {
  if (document.visibilityState === 'visible' && !mailServerUnavailable.value)
    void closeReadElsewhere(router)
}
closeReadOnReturn()
useEventListener(document, 'visibilitychange', closeReadOnReturn)

const Layout = computed(() => {
  if (route.meta.noLayout) return 'div'
  return DefaultLayout
})

const resetDocumentScroll = () => {
  requestAnimationFrame(() => {
    if (window.scrollY) window.scrollTo(0, 0)
  })
}

useFollowOpenFolder()

onMounted(() => {
  window.addEventListener('keydown', handleGlobalShortcuts)
  window.addEventListener('focusout', resetDocumentScroll)
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleGlobalShortcuts)
  window.removeEventListener('focusout', resetDocumentScroll)
})
</script>
