<template>
  <!-- Mail's own bottom bar on a phone, where Mail is an app of its own (ticket 047): the
       folder you are in, Search, and your profile. No other apps here: each is its own.
       Profile is Mail's own page: the accounts to switch between, the settings, and Log Out.
       Compose is the round button over the island. It gives the bottom over to the selection bar
       while mail is selected. -->
  <PhoneTabBar
    :label="__('Mail')"
    :tabs
    :action="
      searching || onProfile
        ? undefined
        : {
            label: __('Compose'),
            icon: 'lucide-square-pen',
            onClick: () => openComposePage(router, store.accountId),
          }
    "
    :hidden="isMobileSelectionActive"
    :transition-name="showSettings ? undefined : 'mail-tab-bar'"
  />
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { openComposePage } from '@/apps/mail/composables/composeHandoff'
import { userStore } from '@/apps/mail/stores/user'
import { getIcon, getIconClass } from '@/apps/mail/utils'
import { useMobileSearch, useMobileSelection } from '@/apps/mail/utils/composables'
import {
  INBOX_FOLDER,
  mailboxIdForParam,
  prefersUnified,
  STARRED_FOLDER,
  UNIFIED_ROUTE,
  UNIFIED_THREAD_ROUTE,
  unifiedFolderIcon,
  unifiedFolderLabel,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { openAreaSidebar } from '@/platform/area-sidebar'
import { whenIdle } from '@/platform/idle'
import PhoneTabBar from '@/platform/phone-chrome/PhoneTabBar.vue'
import { useSession } from '@/platform/session'
import { showSettings } from '@/platform/settings'

const route = useRoute()
const router = useRouter()
const session = useSession()
const store = userStore()
const { openSearch } = useMobileSearch()
const { isMobileSelectionActive } = useMobileSelection()

const accountLabel = computed(
  () => session.user.value?.fullName || session.user.value?.id || __('Profile'),
)
const searching = computed(() => route.params.mailbox === 'search')
const onProfile = computed(() => route.name === 'mail-profile')
const inFolder = computed(() => !searching.value && !onProfile.value)
const openProfile = () =>
  void router.push({ name: 'mail-profile', params: { accountId: store.accountId } })
// The Settings tab's page loads while Mail is idle, so the tab opens without waiting for its code.
// The route loads the same module, so it is fetched once. A failed load is tried again on the tap.
onMounted(() =>
  whenIdle(() => void import('@/apps/mail/pages/ProfileView.vue').catch(() => undefined), 3000),
)
// The folder the list shows: the tab takes its icon and name, as develop's did.
const current = computed(() => {
  const param = route.params.mailbox
  if (!param || param === 'search') return undefined
  const id = mailboxIdForParam(param, store.mailboxes.data)
  return store.mailboxes.data?.find((m) => m.id === id)
})
const starred = computed(() => route.params.mailbox === STARRED_FOLDER)
// A folder merged across the accounts, by its slug.
const unified = computed(() =>
  [UNIFIED_ROUTE, UNIFIED_THREAD_ROUTE].includes(String(route.name))
    ? String(route.params.folder)
    : undefined,
)
const folderLabel = computed(() => {
  if (unified.value) return unifiedFolderLabel(unified.value, store.unifiedFolders.data)
  if (starred.value) return __('Starred')
  return current.value?._name ?? __('Inbox')
})
const folderIcon = computed(() => {
  if (unified.value) return unifiedFolderIcon(unified.value, store.unifiedFolders.data)
  if (starred.value) return 'star'
  return current.value ? getIcon(current.value) : 'inbox'
})

// Tapped from a folder, it opens the folders; from anywhere else (Search, Profile), it goes back to
// the Inbox: every account's, for a reader who chose All accounts and still has more than one.
const openFolders = () => {
  if (current.value || unified.value || starred.value) return openAreaSidebar('mail')
  const accounts = store.userResource?.data?.accounts?.length ?? 0
  void router.push(
    prefersUnified() && accounts > 1
      ? unifiedFolderRoute(INBOX_FOLDER)
      : { name: 'mail-mailbox', params: { accountId: store.accountId, mailbox: INBOX_FOLDER } },
  )
}

const tabs = computed(() => [
  {
    key: 'folder',
    label: folderLabel.value,
    icon: getIconClass(folderIcon.value),
    active: inFolder.value,
    open: openFolders,
  },
  {
    key: 'search',
    label: __('Search'),
    icon: 'lucide-search',
    active: searching.value,
    open: openSearch,
  },
  {
    key: 'profile',
    label: __('Settings'),
    avatar: { image: session.user.value?.avatar, label: accountLabel.value },
    active: onProfile.value,
    open: openProfile,
  },
])
</script>
