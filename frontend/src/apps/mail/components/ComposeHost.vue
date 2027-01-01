<template>
  <SendMail
    v-if="!isMobile"
    :key="composeKey"
    v-model="showCompose"
    :mail-details="composeDetails"
    :account="composeDetails?.account"
    :start-minimised="composeDetails?.minimised"
    :closes-with-page="away"
    @reload-mails="requestListReload()"
  />
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import SendMail from '@/apps/mail/components/SendMail.vue'
import { openComposePage } from '@/apps/mail/composables/composeHandoff'
import { userStore } from '@/apps/mail/stores/user'
import type { ComposeMailData } from '@/apps/mail/types'
import { useComposeMail, useListReload, useScreenSize } from '@/apps/mail/utils/composables'
import { composeLink } from '@/apps/mail/utils/composeLink'

const { away = false } = defineProps<{
  away?: boolean
}>()

const store = userStore()
const router = useRouter()
const { isMobile } = useScreenSize()
const { requestListReload } = useListReload()

const showCompose = ref(false)
const composeKey = ref(0)
const composeDetails = ref<ComposeMailData>()

const open = (details: ComposeMailData) => {
  if (isMobile.value) {
    if (away) void router.push(composeLink(details.to ?? []))
    else void openComposePage(router, details.account ?? store.accountId, details)
    return
  }
  if (away && !store.accountId) {
    const to = (details.to ?? []).map(({ email }) => encodeURIComponent(email))
    window.open(`mailto:${to.join(',')}`, '_self')
    return
  }
  composeDetails.value = details
  composeKey.value++
  showCompose.value = true
}

const { composeRequest, clearComposeRequest } = useComposeMail()
watch(
  composeRequest,
  (details) => {
    if (!details) return
    open(details)
    clearComposeRequest()
  },
  { immediate: true },
)
</script>
