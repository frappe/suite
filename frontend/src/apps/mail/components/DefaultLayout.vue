<template>
  <div
    v-if="userResource?.data?.name"
    class="relative flex h-full min-h-0 flex-col"
    :class="{ 'pt-[env(safe-area-inset-top)]': isMobile && !shellChrome }"
  >
    <AppSidebar />
    <div class="isolate flex min-h-0 flex-1 text-base">
      <div
        id="scrollContainer"
        class="w-full overflow-auto max-sm:flex max-sm:flex-col max-sm:overflow-hidden"
        :class="{
          'pb-[calc(5rem+env(safe-area-inset-bottom))]':
            shellChrome && !route.meta.scrollsUnderPhoneBar,
        }"
      >
        <slot />
      </div>
      <EventPopover
        :open="!!selectedEvent && !!cardAnchor && !isMobile"
        :anchor="cardAnchor?.element ?? null"
        :side="cardAnchor?.side ?? 'right'"
        @close="selectedEvent = null"
      >
        <EventDetail
          v-if="selectedEvent"
          :key="selectedEvent.id + (selectedEvent.recurrence_id ?? '')"
          variant="popover"
          :calendar-event="selectedEvent"
          @close="selectedEvent = null"
          @edit="openEventInCalendar"
          @email-participants="emailEventParticipants"
        />
      </EventPopover>
      <ComposeHost />
    </div>
  </div>
</template>
<script setup lang="ts">
import { whenever } from '@vueuse/core'
import { computed, provide, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { eventRoute } from '@/apps/calendar'
import EventDetail from '@/apps/calendar/components/EventDetail.vue'
import EventPopover from '@/apps/calendar/components/EventPopover.vue'
import dayjs from '@/apps/calendar/utils/dayjs'
import AppSidebar from '@/apps/mail/components/AppSidebar.vue'
import ComposeHost from '@/apps/mail/components/ComposeHost.vue'
import { openComposePage } from '@/apps/mail/composables/composeHandoff'
import { isComposeWindowOpen } from '@/apps/mail/composables/useComposeWindow'
import { recoverDraftCopies } from '@/apps/mail/composables/useDraftRecovery'
import { useQuota } from '@/apps/mail/composables/useQuota'
import { useUpcomingEvents } from '@/apps/mail/composables/useUpcomingEvents'
import { userStore } from '@/apps/mail/stores/user'
import type { ComposeMailData, MailRecipient } from '@/apps/mail/types'
import { raiseToast } from '@/apps/mail/utils'
import {
  useComposeMail,
  useDiscardingDrafts,
  useKeyboardOpen,
  useListReload,
  useMobileSearch,
  useScreenSize,
} from '@/apps/mail/utils/composables'
import { resumeRunningActs } from '@/apps/mail/utils/conversationActs'
import { resumeRemovals } from '@/apps/mail/utils/pendingRemovals'
import { useShellPhoneChrome } from '@/platform/phone-chrome'

const store = userStore()
const { userResource } = store

const { isMobile } = useScreenSize()
useQuota()
const { requestListReload } = useListReload()
const { holdDraft, releaseDraft } = useDiscardingDrafts()
void resumeRemovals(requestListReload, { hold: holdDraft, release: releaseDraft })
resumeRunningActs()

const router = useRouter()
const route = useRoute()
const { selectedEvent, cardAnchor } = useUpcomingEvents()

const isThreadOpen = computed(() => !!route.params.threadID)
const keyboardOpen = useKeyboardOpen()
const shellChrome = computed(() => isMobile.value && !isThreadOpen.value && !keyboardOpen.value)
useShellPhoneChrome(shellChrome)

const { isSearchRoute, paletteOpen } = useMobileSearch()

watch(isSearchRoute, (active) => {
  if (!active) paletteOpen.value = false
})

provide('$dayjs', dayjs)

const openEventInCalendar = () => {
  if (!selectedEvent.value) return
  const target = eventRoute(selectedEvent.value, store.accountId)
  selectedEvent.value = null
  const { event, recurrence, ...query } = target.query
  router.push({ ...target, query: { ...query, edit: event, editRecurrence: recurrence } })
}

const { composeRequest, requestCompose } = useComposeMail()
whenever(
  () => !!userResource.data?.accounts?.length && userResource.data,
  ({ name, accounts }) =>
    void recoverDraftCopies({
      user: name,
      accounts: accounts.map((account) => account.id),
      isThreadOpen: isThreadOpen.value,
      openMinimised: (draft) => {
        if (isMobile.value || isComposeWindowOpen() || composeRequest.value) return false
        requestCompose({ ...draft, minimised: true })
        return true
      },
      onSaved: () => {
        raiseToast(__('Draft saved'))
        requestListReload()
      },
    }),
  { immediate: true, once: true },
)
const emailEventParticipants = (people: MailRecipient[]) => {
  selectedEvent.value = null
  requestCompose({ to: people })
}

const openCompose = (details: ComposeMailData) => {
  if (isMobile.value) {
    openComposePage(router, details.account ?? store.accountId, details)
    return
  }
  requestCompose(details)
}

const emailParticipants = (emails: string[]) =>
  openCompose({ to: emails.map((email) => ({ email })) })

watch(
  () => route.query.compose,
  (compose) => {
    if (!compose) return
    const to = String(route.query.to || '')
      .split(',')
      .filter(Boolean)
    emailParticipants(to)
    const { compose: _compose, to: _to, ...query } = route.query
    router.replace({ query })
  },
  { immediate: true },
)
</script>
