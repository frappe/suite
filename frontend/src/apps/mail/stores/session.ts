import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { api, useQuery } from '@/api'
import router from '@/apps/mail/router'
import { userStore } from '@/apps/mail/stores/user'
import { raiseToast } from '@/apps/mail/utils'
import { getSessionUser, useSessionStore } from '@/boot/session'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

export const sessionStore = defineStore('mail-session', () => {
  const session = useSessionStore()
  const { loadUser, reset } = userStore()

  const platformSession = useSession()
  const isLoggingIn = ref(false)
  const loginError = ref<Error | null>(null)
  async function login(usr: string, pwd: string) {
    isLoggingIn.value = true
    loginError.value = null
    try {
      await platformSession.login(usr, pwd)
      if (platformSession.user.value?.security_enrollment_required) {
        await router.replace('/suite/security-setup')
        return
      }
      reset()
      await loadUser()
      if (platformSession.user.value?.id === 'Administrator') window.location.replace('/app')
      else await router.replace({ name: 'mail-root-shortcut' })
    } catch (cause) {
      loginError.value = cause instanceof Error ? cause : new Error(String(cause))
      throw cause
    } finally {
      isLoggingIn.value = false
    }
  }

  const logout = session.logout

  const branding = useQuery(api.mail.public.branding)

  const handleSessionExpired = (): void => {
    if (getSessionUser()) return
    if (!session.user) return

    platformSession.expire()
    session.user = null
    reset()
    raiseToast(__('You have been signed out. Sign in again.'), 'error')
    router.replace('/login?redirect-to=/mail')
  }

  return {
    isLoggedIn: computed(() => session.isLoggedIn),
    login,
    isLoggingIn,
    loginError,
    logout,
    branding,
    handleSessionExpired,
  }
})
