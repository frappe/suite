<template>
  <PhoneSearchRecents
    :searches="recentSearches"
    :hint="__('Search finds words in the subject, the people and the body of your mail.')"
    @run="runAgain"
    @forget="forgetSearch"
    @clear="clearRecentSearches"
  />
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'

import type { MailRecentSearch } from '@/apps/mail/components/CommandPalette/types'
import { useRecentMailSearches } from '@/apps/mail/composables/recentMailSearches'
import { userStore } from '@/apps/mail/stores/user'
import { mailSearchRoute } from '@/apps/mail/utils/composables'
import PhoneSearchRecents from '@/platform/phone-search/PhoneSearchRecents.vue'
import { translate as __ } from '@/platform/translation'

const router = useRouter()
const store = userStore()
const { recentSearches, forgetSearch, clearRecentSearches } = useRecentMailSearches()

// As it ran, but for a folder from another account: a folder's id names one account's folder.
const runAgain = (recent: MailRecentSearch) => {
  const { inMailbox, ...query } = recent.filters
  if (inMailbox && recent.account === store.accountId) query.inMailbox = inMailbox
  if (recent.text) query.text = recent.text
  void router.replace(mailSearchRoute(store.accountId, query))
}
</script>
