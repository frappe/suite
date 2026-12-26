import { watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { toast } from '@/platform/feedback'
import { useSession } from '@/platform/session'
import { openSettings } from '@/platform/settings'
import { CONFIRMING_USER, forgetSignInAgain, OPENS_SECURITY } from '@/platform/settings/signInAgain'
import { translate as __ } from '@/platform/translation'

export function useReturnToSecurity(canOpen: Readonly<Ref<boolean>>): void {
  const route = useRoute()
  const router = useRouter()
  const session = useSession()

  async function finishReturn() {
    const confirming = sessionStorage.getItem(CONFIRMING_USER)
    forgetSignInAgain()
    const user = session.user.value
    if (confirming && user && confirming !== user.id) {
      toast.warning(__('You signed in as someone else. You’re now {0}.', [user.email ?? user.id]))
    }
    if (!(OPENS_SECURITY in route.query)) return
    const { [OPENS_SECURITY]: _opened, ...query } = route.query
    await router.replace({ path: route.path, query, hash: route.hash })
    if (canOpen.value && confirming === user?.id) openSettings('account.security')
  }

  watch(
    () =>
      session.status.value === 'authenticated' &&
      route.matched.length > 0 &&
      route.path !== '/login',
    (returned) => {
      if (returned) void finishReturn()
    },
    { immediate: true },
  )
}
