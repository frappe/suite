<template>
  <MobileProfilePage
    :accounts
    :account-id="store.accountId"
    app="mail"
    :all-accounts="{ active: showingAll, unread: unifiedInbox?.unread_threads }"
    :unread="unifiedInbox?.unread_by_account"
    :logout
    @switch-account="onSwitchAccount"
    @switch-to-all="onSwitchToAll"
  >
    <template #header>
      <MobileTitleHeader :title="__('Settings')" />
    </template>
    <template #account>
      <MailStorageCard />
    </template>
  </MobileProfilePage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import { api, client } from '@/api'
import MailStorageCard from '@/apps/mail/components/mobile/MailStorageCard.vue'
import MobileTitleHeader from '@/apps/mail/components/mobile/MobileTitleHeader.vue'
import { sessionStore } from '@/apps/mail/stores/session'
import { userStore } from '@/apps/mail/stores/user'
import { useAccountSwitch } from '@/apps/mail/utils/composables'
import { prefersUnified } from '@/apps/mail/utils/unifiedFolders'
import MobileProfilePage from '@/components/MobileProfilePage.vue'
import { whenIdle } from '@/platform/idle'

const store = userStore()
const { logout } = sessionStore()

onMounted(() =>
  whenIdle(() => {
    const account = store.accountId
    if (!account) return
    for (const read of [
      client.query(api.mail.settings.account, { account }),
      client.query(api.mail.vacation.get, { account }),
      client.query(api.mail.signatures.list),
    ])
      read.catch(() => undefined)
  }),
)

const accounts = computed(() => store.userResource?.data?.accounts ?? [])
const unifiedInbox = computed(() =>
  store.unifiedFolders.data?.find((folder) => folder.slug === 'inbox'),
)

const { switchAccount, switchToAll } = useAccountSwitch()
const showingAll = ref(prefersUnified())
const onSwitchAccount = (accountId: string) => {
  showingAll.value = false
  void switchAccount(accountId)
}
const onSwitchToAll = () => {
  showingAll.value = true
  switchToAll()
}
</script>
