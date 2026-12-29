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
import { useRoute, useRouter } from 'vue-router'

import type { MailRecentSearch } from '@/apps/mail/components/CommandPalette/types'
import { useRecentMailSearches } from '@/apps/mail/composables/recentMailSearches'
import { injectAccountScope } from '@/apps/mail/utils/accountScope'
import { mailSearchRoute } from '@/apps/mail/utils/composables'
import PhoneSearchRecents from '@/platform/phone-search/PhoneSearchRecents.vue'
import { translate as __ } from '@/platform/translation'

const route = useRoute()
const router = useRouter()
const { accountId } = injectAccountScope()
const { recentSearches, forgetSearch, clearRecentSearches } = useRecentMailSearches()

const runAgain = (recent: MailRecentSearch) => {
  const { inMailbox, ...query } = recent.filters
  const all = route.query.all_accounts != null
  if (all) query.all_accounts = '1'
  if (inMailbox && recent.account === (all ? undefined : accountId.value))
    query.inMailbox = inMailbox
  if (recent.text) query.text = recent.text
  void router.replace(mailSearchRoute(accountId.value, query))
}
</script>
