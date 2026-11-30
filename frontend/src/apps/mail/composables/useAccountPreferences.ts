import { computed, ref, watch } from 'vue'

import { api, client, useQuery, type InputOf, type OutputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'

type Preferences = OutputOf<typeof api.mail.settings.account>
type Changes = InputOf<typeof api.mail.settings.updateAccount>['changes']
type Flag =
  | 'block_remote_images'
  | 'create_contacts_after_email_submit'
  | 'destroy_email_after_submit'
  | 'destroy_newsletter_after_submit'
  | 'keep_forwarded_email_in_thread'

export function useAccountPreferences() {
  const store = userStore()
  const saved = useQuery(
    api.mail.settings.account,
    () => !!store.accountId && { account: store.accountId },
  )
  function save(changes: Changes) {
    return client.mutation(api.mail.settings.updateAccount, { account: store.accountId, changes })
  }

  const preferences = ref<Preferences>()
  function showSaved() {
    preferences.value = saved.data && { ...saved.data }
  }

  watch(() => saved.data, showSaved, { immediate: true })

  async function change(changes: Changes) {
    if (!preferences.value) return

    preferences.value = { ...preferences.value, ...changes }
    await save(changes).catch(showSaved)
  }

  function flag(field: Flag) {
    return computed({
      get: () => !!preferences.value?.[field],
      set: (isOn) => void change({ [field]: isOn ? 1 : 0 }),
    })
  }

  const settled = computed(() => saved.status !== 'pending')

  return { preferences, settled, change, flag }
}
