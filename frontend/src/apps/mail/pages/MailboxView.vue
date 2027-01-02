<template>
  <PageHeader class="hidden sm:flex">
    <div class="flex h-12 min-w-0 flex-1 items-center space-x-2 py-2.5">
      <Breadcrumbs
        v-if="!inboxTab"
        class="-ml-0.5"
        :items="[
          {
            label: mailboxName,
            route: { name: 'mail-mailbox', params: { accountId, mailbox: mailboxInUrl() } },
          },
        ]"
      />
      <InboxHeaderTabs
        v-else
        class="-my-2.5 min-w-0 self-stretch"
        :tabs="byLatestMail(inboxTabs, categoryCards)"
        :active="inboxTab"
        :route-for="routeForTab"
      />
    </div>
    <div class="flex h-12 shrink-0 items-center py-2.5">
      <HeaderActions view-menu :inbox="mailbox === mailboxIds.inbox" />
    </div>
  </PageHeader>

  <div v-if="showDeleteBanner && !isMobile" class="space-x-1 border-b px-3 py-2.5 sm:px-5">
    <span class="text-ink-gray-5">
      {{ __('Items in this folder will be automatically deleted after 30 days.') }}
    </span>
    <Button
      :label="__('Empty {0}', [mailboxName])"
      variant="ghost"
      theme="red"
      @click="showEmptyMailbox = true"
    />
  </div>

  <div
    class="relative flex max-sm:min-h-0 max-sm:flex-1 max-sm:!h-auto"
    :class="showDeleteBanner ? 'h-[calc(100dvh-6.125rem)]' : 'h-[calc(100dvh-3.0625rem)]'"
  >
    <template v-if="listFramed">
      <ThreadPane
        :thread-open="!!threadID"
        @touch-start="onThreadTouchStart"
        @touch-move="onThreadTouchMove"
        @touch-end="onThreadTouchEnd"
        @touch-cancel="onThreadTouchCancel"
      >
        <template #list>
          <SearchResultsHeader v-if="mailbox === 'search' && !isMobile" />
          <PhoneSearchBar
            v-if="mailbox === 'search' && isMobile"
            ref="phoneSearch"
            :count="searchCount"
          />

          <div v-if="isMobile" class="relative shrink-0">
            <PhoneTitleHeader
              v-if="mailbox !== 'search'"
              :with-back="!!inboxTab && inboxTab !== 'primary'"
              :menu-area="!inboxTab || inboxTab === 'primary' ? 'mail' : undefined"
              :title="inboxTab && inboxTab !== 'primary' ? tabName(inboxTab) : mailboxName"
              @back="router.push(routeForTab('primary'))"
            >
              <template v-if="clearScope || showDeleteBanner" #actions>
                <div class="mr-2.5 flex items-center">
                  <ClearListMenu
                    :scope="clearScope"
                    :empty-folder="showDeleteBanner ? __('Empty {0}', [mailboxName]) : undefined"
                    :empty="listState === 'empty'"
                    :target="{ account: accountId, mailbox }"
                    :inbox="mailbox === mailboxIds.inbox && (!inboxTab || inboxTab === 'primary')"
                    @empty-folder="showEmptyMailbox = true"
                  />
                </div>
              </template>
            </PhoneTitleHeader>

            <PhoneListHead :into="listTop">
              <CategoryCards
                v-if="inboxTab === 'primary'"
                :cards="categoryCards"
                :ready="categoryCardsReady"
                :route-for="routeForTab"
              />

              <p
                v-if="showDeleteBanner && mailbox !== 'search'"
                class="text-p-sm text-ink-gray-5 px-4 pb-3"
              >
                {{ __('Deleted forever after 30 days') }}
              </p>

              <MailListToolbar
                v-if="mailbox !== 'search'"
                :title="title"
                :filter-options="FILTER_OPTIONS"
              >
                <template #filter>
                  <ListFilterChips
                    :filter-options="FILTER_OPTIONS"
                    :filter="filter"
                    :clear="clearFilter"
                    :outline="inboxTab === 'primary' && !categoryCardsReady"
                  />
                </template>
              </MailListToolbar>
            </PhoneListHead>
          </div>

          <MailListToolbar
            v-if="!isMobile"
            :title="title"
            :filter-options="FILTER_OPTIONS"
            :show-filter="!selections.length && mailbox !== 'search'"
            :show-actions="!selections.length"
            :fetching="isFetching"
            @refresh="refreshThreads()"
          >
            <template #lead>
              <div v-if="!isAllAccountsSearch" class="mr-5">
                <SelectAllCheckbox
                  :selected="isAllSelected"
                  :some="selections.length > 0"
                  @toggle="toggleSelectAll"
                />
              </div>
            </template>

            <template v-if="!selections.length && mailbox !== 'search'" #filter>
              <ListFilterChips
                :filter-options="FILTER_OPTIONS"
                :filter="filter"
                :clear="clearFilter"
              />
            </template>

            <template #actions>
              <ClearListMenu
                v-if="clearScope && !selections.length && listState !== 'empty'"
                :scope="clearScope"
                :target="{ account: accountId, mailbox }"
              />
              <SelectActionButtons
                v-if="selections.length"
                :actions="selectActions"
                :filing="folderSelectionOptions"
                :collapsed="showReadingPane"
              />
            </template>
          </MailListToolbar>

          <PullToRefreshIndicator
            v-if="isMobile"
            :offset="pull.offset"
            :progress="pull.progress"
            :pulling="pull.pulling"
            :refreshing="pull.refreshing"
          />
          <div v-if="listState === 'loading'" class="min-h-0 flex-1 overflow-hidden">
            <div ref="listTop" />
            <MailListSkeleton :selectable="!isAllAccountsSearch" :date-headers="headersVisible" />
          </div>

          <div
            v-else-if="threadRows.length || unsavedRows.length"
            ref="mailList"
            class="h-full overflow-y-auto overscroll-contain max-sm:pb-[calc(9rem+env(safe-area-inset-bottom))]"
            :style="pull.listStyle"
            @focusin="onListFocusIn"
          >
            <div ref="listTop" />
            <UnsavedDraftRow
              v-for="draft in unsavedRows"
              :key="draft.key"
              :draft
              @reopen="unsaved.reopen(draft)"
              @discard="unsaved.discard(draft)"
            />
            <LoadError
              v-if="!threadRows.length && listState === 'error'"
              :title="__('Could not load the list.')"
              :error="activeThreads.error"
              @retry="retryList"
            />
            <div v-for="(group, key) in groupedThreads" :key="key">
              <MailGroupHeader
                v-if="headersVisible"
                :date-key="key"
                :collapsed="collapsedGroups.includes(key)"
                :collapsible="!isLastGroup(key)"
                :focused="cursorRowKey === `group:${key}`"
                :selected="isGroupSelected(key)"
                @toggle="toggleGroupCollapse(key)"
                @clear="clearAllReturned"
              >
                <template #lead="{ label }">
                  <div
                    v-if="!isAllAccountsSearch && (!isMobile || mobileSelectionMode)"
                    class="checkbox-hitbox -mx-3 -my-2.5 flex cursor-pointer items-center py-2.5 pl-3 pr-8"
                    @click.stop.prevent="toggleSelect(getGroupThreads(key), !isGroupSelected(key))"
                  >
                    <Checkbox
                      :model-value="isGroupSelected(key)"
                      size="md"
                      class="pointer-events-none [&_input]:mt-0"
                      :aria-label="__('Select all of {0}', [label])"
                    />
                  </div>
                </template>
              </MailGroupHeader>
              <template v-if="isMobile || !collapsedGroups.includes(key)">
                <template v-for="row in groupedRows[key]" :key="row.key">
                  <StackListItem
                    v-if="row.type === 'stack'"
                    :drafts="mailbox === mailboxIds.drafts"
                    :unarchive="true"
                    :threads="row.threads"
                    :expanded="row.expanded"
                    :selection-mode="mobileSelectionMode"
                    :is-selected="isStackSelected(row.threads.map((t) => t.thread_id))"
                    :class="rowClasses(row)"
                    :data-row-key="row.key"
                    @toggle="toggleStack(row)"
                    @set-seen="(seen: boolean) => stackSetSeen(row.threads, seen)"
                    @archive-threads="stackArchive(row.threads)"
                    @unarchive-threads="handleUnarchiveThreads(stackIDs(row.threads))"
                    @trash-threads="stackTrash(row.threads)"
                    @delete-threads="stackDelete(row.threads)"
                    @set-selected="
                      (selected: boolean) =>
                        toggleSelect(
                          row.threads.map((t) => t.thread_id),
                          selected,
                        )
                    "
                  />
                  <MailListItem
                    v-else
                    :mailbox
                    :drafts="mailbox === mailboxIds.drafts"
                    :unarchive="!isAllAccountsSearch"
                    :mail="row.thread"
                    :unsaved="unsaved.unsavedIn(row.thread)"
                    @open-unsaved="reopenUnsavedIn(row.thread)"
                    :account-id="mailbox === 'search' ? row.thread.account : undefined"
                    :account-label="
                      isAllAccountsSearch ? store.accountLabel(row.thread.account_name) : undefined
                    "
                    :selectable="!isAllAccountsSearch"
                    :selection-mode="mobileSelectionMode"
                    :is-selected="selections.includes(row.thread.thread_id)"
                    :hide-sender="row.inStack"
                    :draggable="!isMobile && !isAllAccountsSearch && mailbox !== mailboxIds.drafts"
                    :screened="screener.active.value && screener.isScreened(row.thread)"
                    :pinnable="pinnable"
                    :class="rowClasses(row)"
                    :data-row-key="row.key"
                    @set-pinned="(pinned: boolean) => pinThreads([row.thread], pinned, mailbox)"
                    @drag-start="(e: DragEvent) => startThreadDrag(row.thread, e)"
                    @drag-end="threadDrag.end()"
                    @set-seen="(seen: boolean) => rowSetSeen(row.thread, seen)"
                    @archive-thread="rowArchive(row.thread)"
                    @unarchive-thread="handleUnarchiveThreads([row.thread.thread_id])"
                    @trash-thread="rowTrash(row.thread)"
                    @delete-thread="junkOrDeleteThreads([row.thread.thread_id], false)"
                    @set-flagged="(flagged: boolean) => rowSetFlagged(row.thread, flagged)"
                    @set-selected="
                      (selected: boolean) =>
                        !isAllAccountsSearch && toggleSelect([row.thread.thread_id], selected)
                    "
                  />
                </template>
              </template>
            </div>
            <div ref="loadMoreSentinel" class="h-px" />
            <div v-if="loadingMore" class="flex justify-center py-4 sm:py-3">
              <span
                class="lucide-loader-circle text-ink-gray-5 size-5 animate-spin sm:size-4"
                aria-hidden="true"
              />
            </div>
            <JunkAndTrashRow
              v-else-if="
                mailbox === 'search' && junkAndTrash.leftOut.value?.count && !searchResults.hasNext
              "
              :label="junkAndTrash.label.value"
              @toggle="junkAndTrash.show(!junkAndTrash.shown.value)"
            />
          </div>
          <div v-else class="flex h-full flex-col">
            <div ref="listTop" />
            <PhoneSearchRecents
              v-if="isMobile && mailbox === 'search' && !hasSearchQuery && listState !== 'error'"
              class="min-h-0 flex-1 overflow-y-auto"
            />
            <div v-else class="flex min-h-0 flex-1 items-center justify-center">
              <SearchResultsState
                v-if="mailbox === 'search' && hasSearchQuery"
                v-bind="searchEmptyState"
                :failed="listState === 'error'"
                :retry="refetchThreads"
              />
              <LoadError
                v-else-if="listState === 'error'"
                :title="__('Could not load the list.')"
                :error="activeThreads.error"
                @retry="retryList"
              />
              <div v-else class="text-ink-gray-5 flex flex-col items-center">
                <NoMails
                  v-if="mailbox !== 'search' && (isMobile || !showReadingPane)"
                  class="text-ink-gray-2 mb-2 size-16"
                />
                <p>
                  {{
                    mailbox !== 'search'
                      ? filter
                        ? __('No mail matches the selected filter.')
                        : __('No mail in {0}.', [
                            inboxCategory ? tabName(inboxCategory) : mailboxName,
                          ])
                      : __('Search your mail')
                  }}
                </p>
              </div>
            </div>
          </div>
        </template>

        <MailThread
          v-for="pane in threadPanes"
          :key="pane.key"
          :ref="holdThreadPane(pane)"
          :account="viewedAccount"
          :swipe="threadSwipe"
          :beside="pane.beside"
          :mailbox
          :thread-i-d="pane.id"
          :threads="threadIDs"
          :threads-loading="listState === 'loading'"
          :listed="pane.row"
          :account-address="
            isAllAccountsSearch ? store.accountAddress(pane.row?.account_name) : undefined
          "
          :land-on="mailbox === 'search' ? pane.row?.match_id : undefined"
          :can-go-next="canGoNext"
          :returned="!!pane.row?.returned"
          :no-reply="!!pane.row?.no_reply"
          :snoozed-at="pane.row?.snoozed_at"
          :returned-at="pane.row?.returned_at"
          @reload-mails="resetThreads"
          @set-seen="
            (seen: boolean, ids: string[]) =>
              handleSetSeen({ [Number(seen)]: [threadID!] }, seen, ids)
          "
          @sync-unseen="handleSyncUnseen"
          @set-flagged="(ids: string[], flagged: boolean) => setFlaggedSubmit({ ids, flagged })"
          @set-pinned="
            (ids: string[], pinned: boolean, folder: string) =>
              pinMails(viewedAccount, ids, pinned, folder)
          "
          @snooze-thread="(until: string) => snoozeTo([threadID!], until)"
          @unsnooze-thread="unsnoozeThreads([threadID!])"
          @clear-returned="currentThread && clearReturned([currentThread], accountId)"
          @archive-thread="handleArchiveThreads([threadID!])"
          @unarchive-thread="handleUnarchiveThreads([threadID!])"
          @move-thread="
            (moveToMailbox: string) => handleMoveThreads({ [moveToMailbox]: [threadID!] })
          "
          @add-thread-to-mailbox="
            (mailboxId: string) => handleAddThreadsToMailbox(mailboxId, [threadID!])
          "
          @remove-thread-from-mailbox="
            (mailboxId: string) => handleRemoveThreadsFromMailbox(mailboxId, [threadID!])
          "
          @set-spam-status="
            (spam: boolean) =>
              spam
                ? junkOrDeleteThreads([threadID!], true)
                : handleSetSpamStatus({ 0: [threadID!] })
          "
          @delete-thread="junkOrDeleteThreads([threadID!], false)"
          @move-mail="handleMailMove"
          @mark-mail-spam="handleMailSpam"
          @delete-mail="handleMailDelete"
          @prev-thread="goToThreadByOffset(-1)"
          @next-thread="goToThreadByOffset(1)"
        />
      </ThreadPane>
    </template>

    <div v-else class="flex w-full flex-col">
      <PhoneTitleHeader v-if="isMobile" menu-area="mail" :title="mailboxName" />
      <LoadError
        v-if="listState === 'error'"
        class="flex-1"
        :title="__('Could not load the list.')"
        :error="activeThreads.error"
        @retry="retryList"
      />
      <div v-else class="text-ink-gray-5 flex flex-1 flex-col items-center justify-center">
        <NoMails class="text-ink-gray-2 mb-2 h-16 w-16" />
        <p>{{ __('No mail in {0}.', [mailboxName]) }}</p>
      </div>
    </div>
  </div>

  <AdaptiveDialog v-model:open="showEmptyMailbox" v-bind="emptyMailboxOptions" />
  <AdaptiveDialog v-model:open="showJunkOrDeleteThreads" v-bind="junkOrDeleteThreadsOptions" />
  <SnoozeMenu
    v-model:open="showSnooze"
    v-model:picking="pickingSnooze"
    :current="snoozedUntilOf(snoozing)"
    @pick="(until: string) => snoozeTo(snoozing, until)"
  />
  <MobileSelectionBar
    :open="mobileSelectionMode"
    :actions="selectActions"
    :extra-options="folderSelectionOptions"
    :count="selections.length"
    :all-selected="isAllSelected"
    @toggle-all="toggleSelectAll"
  />
</template>
<script setup lang="ts">
import { Breadcrumbs, Button, Checkbox, PageHeader } from 'frappe-ui'
import {
  computed,
  h,
  onMounted,
  onScopeDispose,
  onUnmounted,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client, useInfiniteQuery, useMutation, type InputOf } from '@/api'
import ClearListMenu from '@/apps/mail/components/ClearListMenu.vue'
import HeaderActions from '@/apps/mail/components/HeaderActions.vue'
import NoMails from '@/apps/mail/components/Icons/NoMails.vue'
import InboxHeaderTabs from '@/apps/mail/components/InboxHeaderTabs.vue'
import JunkAndTrashRow from '@/apps/mail/components/JunkAndTrashRow.vue'
import ListFilterChips from '@/apps/mail/components/ListFilterChips.vue'
import MobileSelectionBar from '@/apps/mail/components/ListSelection/MobileSelectionBar.vue'
import SelectActionButtons from '@/apps/mail/components/ListSelection/SelectActionButtons.vue'
import SelectAllCheckbox from '@/apps/mail/components/ListSelection/SelectAllCheckbox.vue'
import LoadError from '@/apps/mail/components/LoadError.vue'
import MailGroupHeader from '@/apps/mail/components/MailGroupHeader.vue'
import MailListItem from '@/apps/mail/components/MailListItem.vue'
import MailListSkeleton from '@/apps/mail/components/MailListSkeleton.vue'
import MailListToolbar from '@/apps/mail/components/MailListToolbar.vue'
import MailThread from '@/apps/mail/components/MailThread.vue'
import CategoryCards from '@/apps/mail/components/mobile/CategoryCards.vue'
import PhoneListHead from '@/apps/mail/components/mobile/PhoneListHead.vue'
import PhoneSearchBar from '@/apps/mail/components/mobile/PhoneSearchBar.vue'
import PhoneSearchRecents from '@/apps/mail/components/mobile/PhoneSearchRecents.vue'
import PullToRefreshIndicator from '@/apps/mail/components/PullToRefreshIndicator.vue'
import SearchResultsHeader from '@/apps/mail/components/SearchResultsHeader.vue'
import SnoozeMenu from '@/apps/mail/components/SnoozeMenu.vue'
import StackListItem from '@/apps/mail/components/StackListItem.vue'
import ThreadPane from '@/apps/mail/components/ThreadPane.vue'
import UnsavedDraftRow from '@/apps/mail/components/UnsavedDraftRow.vue'
import { byLatestMail, useCategoryCards } from '@/apps/mail/composables/useCategoryCards'
import { listScope } from '@/apps/mail/composables/useClearList'
import { useClearReturned } from '@/apps/mail/composables/useClearReturned'
import { useConversationPrefetch } from '@/apps/mail/composables/useConversationPrefetch'
import { tabName, useInboxTabs } from '@/apps/mail/composables/useInboxTabs'
import { useJunkAndTrashMatches } from '@/apps/mail/composables/useJunkAndTrashMatches'
import { useKeptRead } from '@/apps/mail/composables/useKeptRead'
import { useListRows, type NavRow } from '@/apps/mail/composables/useListRows'
import { useListSelection } from '@/apps/mail/composables/useListSelection'
import { listPageLength, usePaginatedThreads } from '@/apps/mail/composables/usePaginatedThreads'
import { usePullToRefresh } from '@/apps/mail/composables/usePullToRefresh'
import { useRestoredRows } from '@/apps/mail/composables/useRestoredRows'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { useThreadDrag } from '@/apps/mail/composables/useThreadDrag'
import { useThreadPin } from '@/apps/mail/composables/useThreadPin'
import { useThreadSwipe } from '@/apps/mail/composables/useThreadSwipe'
import { useUnsavedDrafts } from '@/apps/mail/composables/useUnsavedDrafts'
import { useMailSocket } from '@/apps/mail/socket'
import { takesPins, userStore, type MailboxRole } from '@/apps/mail/stores/user'
import type { Thread } from '@/apps/mail/types'
import {
  isMac,
  raiseError,
  raisePromiseToast,
  raiseToast,
  shouldIgnoreKeypress,
} from '@/apps/mail/utils'
import { provideAccountScope } from '@/apps/mail/utils/accountScope'
import {
  isSearchFilterKey,
  mailSearchEmptyState,
  mailSearchRoute,
  searchedOnlyAccount,
  useDiscardingDrafts,
  useListReload,
  useMobileSearch,
  useMobileSelection,
  useReadingPane,
  useScreenSize,
  useUndo,
} from '@/apps/mail/utils/composables'
import { utcDayEnd, utcDayStart } from '@/apps/mail/utils/datetime'
import { shownUnread } from '@/apps/mail/utils/folderUnread'
import { useListFilter } from '@/apps/mail/utils/listFilter'
import {
  hasCursor,
  isNavigationKey,
  navigationOffset,
  neighbourAfterRemoval,
  stepFromKey,
  useGPrefix,
} from '@/apps/mail/utils/listNavigation'
import { commonMailboxIds } from '@/apps/mail/utils/mailboxTargets'
import { isLeavingList, isLocked, lockedHereFor, onRunSettled } from '@/apps/mail/utils/runningActs'
import { movedSearchFolder } from '@/apps/mail/utils/searchFolders'
import { selectActions as buildSelectActions } from '@/apps/mail/utils/selectActions'
import { snoozeChoices } from '@/apps/mail/utils/snoozeTimes'
import { threadRow } from '@/apps/mail/utils/threadRows'
import { timeMenuOptions } from '@/apps/mail/utils/timeMenuOptions'
import { mailboxParam, namesList } from '@/apps/mail/utils/unifiedFolders'
import { useThreadActions } from '@/apps/mail/utils/useThreadActions'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { appDocumentTitle, usePageTitle } from '@/platform/page-meta'
import { hidePhoneBarsOnScroll } from '@/platform/phone-chrome'
import PhoneTitleHeader from '@/platform/phone-chrome/PhoneTitleHeader.vue'
import { SearchResultsState } from '@/platform/search-results'
import { translate as __ } from '@/platform/translation'

const {
  accountId,
  mailbox,
  threadID = '',
} = defineProps<{
  accountId: string
  mailbox: string
  threadID?: string
}>()
const route = useRoute()
const router = useRouter()
const { isMobile } = useScreenSize()
const { listReloadRequest, rowReloadRequest } = useListReload()
const { dropViewUndo } = useUndo()
const socket = useMailSocket()
const store = userStore()
const scope = provideAccountScope(() =>
  mailbox === 'search' && store.userResource.data?.accounts?.some(({ id }) => id === accountId)
    ? accountId
    : undefined,
)
const { accountId: viewedAccount, mailboxes, mailboxIds } = scope
const refreshCounts = () =>
  Promise.all([
    store.refreshCounts(),
    viewedAccount.value !== store.accountId && mailboxes.value.refetch().catch(() => {}),
  ])

const showReadingPane = useReadingPane()

const {
  listState,
  listFramed,
  container: mailListRef,
  refetch: refetchThreads,
  refresh: refreshList,
  loadingMore,
  isFetching,
  canGoNext,
  threadIDs,
  threadByOffset,
  loadMoreThenOpenEdge,
  topUpIfShort,
} = usePaginatedThreads({
  query: () => activeThreads.value,
  rows: () => threadRows.value,
  openThreadID: () => threadID,
  onEdgeThread: (id, action) => (action === 'open' ? goToThread(id) : focusOnThread(id)),
  fillProgress: () => visibleThreadCount.value,
  framed: () =>
    mailbox === 'search' ||
    !!inboxTab.value ||
    !!filter.value ||
    filterChanged.value ||
    !!unsavedRows.value.length,
  busy: () => emptyMailbox.isPending || refillPending.value,
  asked: () => mailbox !== 'search' || hasSearchQuery.value,
  refreshesFirst: () => mailbox !== 'search',
})
const unsaved = useUnsavedDrafts({
  user: () => store.userResource.data?.name,
  accounts: () => (mailbox === mailboxIds.value.drafts ? [viewedAccount.value] : []),
  rows: () => threadRows.value,
})
const reopenUnsavedIn = (row: Thread) => {
  const draft = unsaved.unsavedIn(row)
  if (draft) unsaved.reopen(draft)
}
const unsavedRows = computed(() => (filter.value ? [] : unsaved.unlisted.value))
hidePhoneBarsOnScroll(mailListRef, { showOn: useMobileSelection().isMobileSelectionActive })
const listTop = ref<HTMLElement | null>(null)

const stackingEnabled = computed(
  () => !['search', 'starred', mailboxIds.value.sent, mailboxIds.value.drafts].includes(mailbox),
)

const screener = useScreener()

const pinnable = computed(() => takesPins(mailboxes.value.data?.find((m) => m.id === mailbox)))

const {
  headersVisible,
  groupedThreads,
  getGroupThreads,
  isLastGroup,
  collapsedGroups,
  expandedStacks,
  groupedRows,
  visibleThreadCount,
  navigableRows,
  focusedRowKey,
  cursorRowKey,
  showCursor,
  onListFocusIn,
  focusedRow,
  focusRow,
  focusOnThread,
  rowClasses,
  toggleStack,
  toggleGroupCollapse,
  revealThread,
} = useListRows({
  threads: () => threadRows.value ?? [],
  rowKey: (mail: Thread) =>
    isAllAccountsSearch.value ? `${mail.account}:${mail.name}` : mail.name,
  stackingEnabled: () => stackingEnabled.value,
  pinsLead: () => pinnable.value,
  hasMore: () => canGoNext.value,
  openThreadID: () => threadID,
  onOpenThreadHidden: () => goToMailbox(),
  container: mailListRef,
})

const rowThreadIDs = (row: NavRow): string[] =>
  row.type === 'thread'
    ? [row.thread.thread_id]
    : row.type === 'stack'
      ? row.threads.map((t) => t.thread_id)
      : (getGroupThreads(row.dateKey) ?? [])

watch(
  () => threadID,
  (val) => val && revealThread(val),
  {
    immediate: true,
  },
)

const {
  selections,
  isAllSelected,
  mobileSelectionMode,
  toggleSelect,
  moveCursor,
  toggleSelectAll,
  resetSelections,
  isGroupSelected,
  isStackSelected,
} = useListSelection({
  keys: () => threadIDs.value,
  groupKeys: (dateKey) => getGroupThreads(dateKey),
  selectable: (key) => !lockedKeys.value.has(key),
})

const pull = reactive(
  usePullToRefresh({
    scroller: () => mailListRef.value,
    enabled: () => isMobile.value && !mobileSelectionMode.value,
    refresh: () => refreshThreads(),
    screen: () => route.fullPath,
  }),
)

const folderSelectionOptions = computed(() => [
  ...(showMoveTo.value
    ? [{ label: __('Move to'), icon: 'lucide-folder-input', options: moveToOptions.value ?? [] }]
    : []),
  ...(folderOptions.value.length
    ? [{ label: __('Folders'), icon: 'lucide-folders', options: folderOptions.value }]
    : []),
])

const gPrefix = useGPrefix()
const reloadInterval = ref<ReturnType<typeof setInterval>>()
const handleKeyDown = (e: KeyboardEvent) => {
  if (!e.key) return
  const key = e.key.toLowerCase()

  if ((e.metaKey || e.ctrlKey) && key === 'a' && !shouldIgnoreKeypress(e, true)) {
    e.preventDefault()
    gPrefix.disarm()
    return toggleSelectAll(true)
  }
  if (shouldIgnoreKeypress(e)) return
  if (key === 'g') return handleGKeyPress(e)
  if (gPrefix.armed.value) {
    gPrefix.disarm()
    return
  }
  if (key === 'enter') return handleEnter(e)
  if (key === 'escape') return handleEscape(e)
  const hasSelection = selections.value.length > 0 || threadID
  if (hasSelection) handleThreadActions(e, key)
  handleArrowNavigation(e, key)
}
const handleGKeyPress = (e: KeyboardEvent) => {
  const intent = gPrefix.press(e.shiftKey)
  if (intent === 'last') {
    if (threadID) return goToThread(threadIDs.value.at(-1))
    return focusRow(navigableRows.value.at(-1))
  }
  if (intent === 'first') {
    if (threadID) return goToThread(threadIDs.value[0])
    return focusRow(navigableRows.value[0])
  }
}

const handleEnter = (e: KeyboardEvent) => {
  e.preventDefault()
  const row = focusedRow.value
  if (!row) return focusRow(navigableRows.value[0])
  if (row.type === 'thread') return goToThread(row.thread.thread_id)
  if (row.type === 'stack') return toggleStack(row)
  toggleGroupCollapse(row.dateKey)
}
const handleEscape = (e: KeyboardEvent) => {
  e.preventDefault()
  if (selections.value.length) resetSelections()
  else if (threadID) {
    showCursor()
    goToMailbox()
  } else focusedRowKey.value = undefined
}
const handleThreadActions = (e: KeyboardEvent, key: string) => {
  const thread_ids = (selections.value.length ? selections.value : [threadID!]).filter(
    (id) => !lockedKeys.value.has(id) && !lockedHereFor(viewedAccount.value, id),
  )
  if (!thread_ids.length) return

  if (key === (isMac ? 'backspace' : 'delete')) {
    e.preventDefault()
    if (e.shiftKey || mailbox === mailboxIds.value.trash || mailbox === mailboxIds.value.drafts)
      return junkOrDeleteThreads(thread_ids, false)
    return handleMoveThreads({
      [mailboxIds.value.trash]: thread_ids,
    })
  }

  if (mailbox === mailboxIds.value.drafts) return

  if (key === 'u') {
    e.preventDefault()
    return handleSetSeen({
      [Number(e.shiftKey)]: thread_ids,
    })
  }

  const acted = threadRows.value.filter((t) => thread_ids.includes(t.thread_id))
  if (key === 'e') {
    e.preventDefault()
    if (acted.some((t) => t.can_archive)) return handleArchiveThreads(thread_ids)
    if (acted.some((t) => t.can_unarchive)) return handleUnarchiveThreads(thread_ids)
    return
  }

  if (key === '!') {
    e.preventDefault()
    if (!acted.some((t) => t.holds_received)) return
    return junkOrDeleteThreads(thread_ids, true)
  }
}
const handleArrowNavigation = (e: KeyboardEvent, key: string) => {
  if (!isNavigationKey(key)) return
  e.preventDefault()
  const offset = navigationOffset(key)
  const prevIDs = focusedRow.value ? rowThreadIDs(focusedRow.value) : []
  let newIDs: string[] = []

  if (threadID) {
    const next = threadByOffset(offset)
    goToThreadByOffset(offset)
    if (next) newIDs = [next]
  } else {
    const rows = navigableRows.value
    const next = stepFromKey(rows, focusedRowKey.value, offset)
    if (next) {
      focusRow(next)
      newIDs = rowThreadIDs(next)
    } else if (hasCursor(rows, focusedRowKey.value)) loadMoreThenOpenEdge(offset, 'focus')
  }

  moveCursor(prevIDs, newIDs, e.shiftKey)
}
const selectActions = buildSelectActions(
  () => selectedRows.value,
  () => ({
    archive: mailbox === mailboxIds.value.archive,
    trash: mailbox === mailboxIds.value.trash,
    drafts: mailbox === mailboxIds.value.drafts,
    pinnable: pinnable.value,
    snoozable: canSnooze.value && mailbox !== mailboxIds.value.snoozed,
    snoozed: !!mailbox && mailbox === mailboxIds.value.snoozed,
    sent: mailboxIds.value.sent,
    archiveId: mailboxIds.value.archive,
    inboxId: mailboxIds.value.inbox,
  }),
  {
    star: () => setFlaggedByThreadIDs(selections.value, true),
    unstar: () => setFlaggedByThreadIDs(selections.value, false),
    archive: () => handleArchiveThreads(selections.value),
    unarchive: () => handleUnarchiveThreads(selections.value),
    junk: () => junkOrDeleteThreads(selections.value, true),
    notJunk: () => handleSetSpamStatus({ 0: selections.value }),
    trash: () => handleMoveThreads({ [mailboxIds.value.trash]: selections.value }),
    delete: () => junkOrDeleteThreads(selections.value, false),
    read: () => handleSetSeen({ 1: selections.value }),
    unread: () => handleSetSeen({ 0: selections.value }),
    pin: () => pinSelected(true),
    unpin: () => pinSelected(false),
    snooze: () => askSnooze([...selections.value]),
    snoozeMenu: (_, { slots }) =>
      h(
        SnoozeMenu,
        {
          current: snoozedUntilOf(selections.value),
          onPick: (until: string) => snoozeTo([...selections.value], until),
        },
        slots,
      ),
    snoozeOptions: () =>
      timeMenuOptions(
        snoozeChoices(),
        (until) => snoozeTo([...selections.value], until),
        () => askSnooze([...selections.value], true),
      ),
    unsnooze: () => {
      unsnoozeThreads([...selections.value])
      resetSelections()
    },
  },
)

const canSnooze = computed(() =>
  [mailboxIds.value.inbox, mailboxIds.value.archive, mailboxIds.value.snoozed].includes(mailbox),
)
const showSnooze = ref(false)
const pickingSnooze = ref(false)
const snoozing = ref<string[]>([])
const snoozedUntilOf = (ids: string[]) =>
  (ids.length === 1 && threadRows.value?.find((row) => row.thread_id === ids[0])?.snoozed_until) ||
  undefined
const askSnooze = (threadIds: string[], own = false) => {
  snoozing.value = threadIds
  if (own) pickingSnooze.value = true
  else showSnooze.value = true
}
const snoozeTo = (ids: string[], until: string) => {
  resetSelections()
  void snoozeThreads(ids, until)
}

const { pinThreads, pinMails } = useThreadPin()

const { clearReturned } = useClearReturned()
const clearAllReturned = () =>
  clearReturned(
    (threadRows.value ?? []).filter((row) => row.returned),
    accountId,
  )
const pinSelected = (pinned: boolean) => {
  pinThreads(selectedRows.value, pinned, mailbox)
  resetSelections()
}

const refillPending = ref(false)
const mailboxObj = computed(() => mailboxes.value.data?.find((m) => m.id === mailbox))

const isAllAccountsSearch = computed(() => mailbox === 'search' && route.query.all_accounts != null)

const { hasSearchQuery } = useMobileSearch()

const searchResultsLabel = computed(() => {
  if (listState.value === 'error') return ''
  if (searchTotal.value === null) return __('Searching…')
  return searchTotal.value === 1 ? __('1 result') : __('{0} results', [String(searchTotal.value)])
})
const searchCount = computed(() => {
  if (!hasSearchQuery.value || listState.value === 'error') return undefined
  if (searchTotal.value === null) return null
  return searchTotal.value ? searchResultsLabel.value : undefined
})
const searchedText = computed(() =>
  typeof route.query.text === 'string' ? route.query.text.trim() : '',
)
const searchFilterCount = computed(() => Object.keys(route.query).filter(isSearchFilterKey).length)
const removeSearchFilters = () =>
  router.replace(
    mailSearchRoute(viewedAccount.value, {
      ...(searchedText.value && { text: searchedText.value }),
      ...(isAllAccountsSearch.value && { all_accounts: '1' }),
    }),
  )
const searchAllAccounts = () => {
  const { inMailbox, ...query } = route.query
  const folder =
    typeof inMailbox === 'string' && movedSearchFolder(inMailbox, true, mailboxes.value.data)
  void router.replace({
    query: { ...query, ...(folder && { inMailbox: folder }), all_accounts: '1' },
  })
}
const searchEmptyState = computed(() =>
  mailSearchEmptyState({
    text: searchedText.value,
    filtered: !!searchFilterCount.value,
    account: searchedOnlyAccount(isAllAccountsSearch.value, viewedAccount.value),
    junkAndTrash: junkAndTrash.shown.value ? null : junkAndTrash.leftOut.value,
    removeFilters: removeSearchFilters,
    searchAllAccounts,
    showJunkAndTrash: () => junkAndTrash.show(true),
  }),
)
const phoneSearch = useTemplateRef<{ remember: () => void }>('phoneSearch')
watch(
  () => threadID,
  (opened) => {
    if (opened && mailbox === 'search') phoneSearch.value?.remember()
  },
)

const searchTotal = ref<number | null>(null)

const searchFilter = () => {
  const filter: Record<string, unknown> = Object.fromEntries(
    Object.entries(route.query).filter(([key]) => key === 'text' || isSearchFilterKey(key)),
  )
  if (typeof filter.after === 'string' && filter.after) filter.after = utcDayStart(filter.after)
  if (typeof filter.before === 'string' && filter.before) filter.before = utcDayEnd(filter.before)
  return filter
}
const junkAndTrash = useJunkAndTrashMatches({
  asked: () => mailbox === 'search' && hasSearchQuery.value,
  account: () => viewedAccount.value,
  filter: searchFilter,
  allAccounts: () => isAllAccountsSearch.value,
})

const pageLength = listPageLength()
const searchResults = useInfiniteQuery(api.mail.messages.search, () =>
  mailbox === 'search' && hasSearchQuery.value
    ? {
        account: viewedAccount.value,
        filter: searchFilter(),
        limit: pageLength,
        start: 0,
        all_accounts: isAllAccountsSearch.value,
        junk_and_trash: junkAndTrash.shown.value,
      }
    : false,
)
watch(
  () => searchResults.total,
  (total) => {
    searchTotal.value = total ?? null
  },
)
watch(
  () => JSON.stringify(route.query),
  () => {
    if (mailbox === 'search') resetThreads()
  },
)

const {
  filter,
  changed: filterChanged,
  reloadFilter,
  clear: clearFilter,
  FILTER_OPTIONS,
  filterTitle,
} = useListFilter({
  onChange: () => resetThreads(false),
  starrable: () => ![mailboxIds.value.trash, 'starred'].includes(mailbox),
  screenable: () => mailbox === mailboxIds.value.inbox && screener.active.value,
  drafts: () => mailbox === mailboxIds.value.drafts,
})

const {
  tabs: inboxTabs,
  active: inboxTab,
  category: inboxCategory,
  known: inboxTabsKnown,
  routeFor: routeForTab,
} = useInboxTabs(
  () => mailbox === mailboxIds.value.inbox && 'account',
  () => ({ name: 'mail-mailbox', params: { accountId, mailbox: route.params.mailbox } }),
  () => {
    reloadFilter()
    resetThreads(false)
  },
)
const clearScope = computed(() =>
  [
    'search',
    'starred',
    mailboxIds.value.sent,
    mailboxIds.value.drafts,
    mailboxIds.value.trash,
    mailboxIds.value.junk,
  ].includes(mailbox)
    ? undefined
    : listScope(inboxCategory.value, mailboxName.value, filter.value),
)

const threads = useInfiniteQuery(api.mail.threads.list, () =>
  mailbox !== 'search' && inboxTabsKnown.value && namesList(mailbox, mailboxes.value.data)
    ? {
        account: viewedAccount.value,
        mailbox,
        limit: pageLength,
        filter_by: filter.value,
        category: inboxCategory.value,
      }
    : false,
)
const activeThreads = computed(() => (mailbox === 'search' ? searchResults : threads))
const { isDiscarding, withoutHeldDrafts } = useDiscardingDrafts()
const keptRead = useKeptRead({
  filtering: () => !!filter.value?.split(',').includes('unread'),
  scope: () => [mailbox, accountId, filter.value, inboxTab.value],
  key: (thread) => thread.thread_id,
})
const restoredRows = useRestoredRows({
  key: (thread) => thread.thread_id,
  scope: () => [mailbox, accountId, filter.value, inboxTab.value],
  reread: () => refreshList(),
})
const builtRows = new WeakMap<object, Thread>()
const builtRow = (row: Parameters<typeof threadRow>[0]): Thread => {
  const built = builtRows.get(row) ?? threadRow(row, viewedAccount.value)
  builtRows.set(row, built)
  return built
}
const threadRows = computed(() =>
  restoredRows.withRestored(
    keptRead.withKept(
      activeThreads.value.rows
        .filter((row) => !('reaction_only' in row && row.reaction_only))
        .map(builtRow)
        .filter((row) => !isLeavingList(viewedAccount.value, mailbox, row.thread_id))
        .filter((row) => !isDiscarding(row, { inDrafts: mailbox === mailboxIds.value.drafts }))
        .map(withoutHeldDrafts),
    ),
  ),
)
const lockedKeys = computed(
  () => new Set((threadRows.value ?? []).filter(isLocked).map((t: Thread) => t.thread_id)),
)
useConversationPrefetch({
  rows: () => threadRows.value,
  openThread: () => threadID || undefined,
  focusedThreads: () => (focusedRow.value ? rowThreadIDs(focusedRow.value) : []),
  inputFor: (row) => {
    const input: InputOf<typeof api.mail.threads.open> = {
      account: row.account || viewedAccount.value,
      thread_id: row.thread_id,
      view: mailbox || null,
    }
    if (mailbox === 'search' && row.match_id) input.match = row.match_id
    return input
  },
})
watch(threadRows, keptRead.keep)

const showDeleteBanner = computed(
  () =>
    [mailboxIds.value.trash, mailboxIds.value.junk].includes(mailbox) &&
    !!mailboxObj.value?.total_emails &&
    (showReadingPane.value || !threadID),
)

watch(groupedRows, topUpIfShort)

const resetThreads: (reloadMailboxes?: boolean, mailboxRoles?: MailboxRole[]) => void = (
  reloadMailboxes = true,
  mailboxRoles = [],
) => {
  if (mailboxRoles.length && !mailboxRoles.map((m) => mailboxIds.value[m]).includes(mailbox)) return

  refillPending.value = false
  resetSelections()
  if (mailbox === 'search') {
    searchTotal.value = null
    if (!hasSearchQuery.value) {
      searchTotal.value = 0
      return
    }
  }
  const asked = JSON.stringify(route.query)
  void refetchThreads().then(() => {
    if (mailbox === 'search' && JSON.stringify(route.query) === asked)
      searchTotal.value = searchResults.total ?? null
  })
  if (reloadMailboxes) void refreshCounts()
}

watch(listReloadRequest, () => {
  const answering = [mailboxIds.value.drafts, mailboxIds.value.sent]
  if (answering.includes(mailbox)) refreshThreads()
})
watch(rowReloadRequest, (request) => {
  if (threadRows.value.some((row) => row.thread_id === request?.threadId)) refreshThreads()
})
watch(screener.version, () => refreshThreads(false))

const refreshThreads = (reloadMailboxes = true) =>
  Promise.all([refreshList(), reloadMailboxes && refreshCounts()])

const retryList = () => void refetchThreads()
onScopeDispose(onRunSettled(() => refreshThreads()))

const syncAfterAction = () => {
  resetSelections()
  mailboxes.value.refetch().catch(() => {})
}

const removedFrom = new WeakMap<Thread, number>()
const removeThreadsFromList = (ids: string[]): Thread[] => {
  const list = threadRows.value
  const removed = list.filter((row) => ids.includes(row.thread_id))
  const at = keptRead.current()
  removed.forEach((row) => removedFrom.set(row, at))
  keptRead.release(ids)
  restoredRows.leaving(removed, list)
  return removed
}
const refillIfEmpty = () => {
  refillPending.value = false
}
const restoreThreadsToList = (rows: Thread[], inverted?: Promise<unknown>) => {
  for (const row of rows) {
    const at = removedFrom.get(row)
    if (at !== undefined) keptRead.restore([row], at)
  }
  if (inverted) restoredRows.hold(rows, inverted)
  else void refetchThreads()
}
watch(
  () => [mailbox, accountId],
  (_new, old) => {
    if (isAllAccountsSearch.value && mailbox === 'search' && old?.[0] === 'search') return
    reloadFilter()
    focusedRowKey.value = undefined
    collapsedGroups.value = []
    expandedStacks.value = new Set()
    resetThreads(false)
  },
  {
    immediate: true,
  },
)

const pollForChanges = async () => {
  const prevTotal = mailboxObj.value?.total_emails
  await refreshCounts()
  if (mailboxObj.value?.total_emails !== prevTotal) refreshThreads(false)
}

const onMailChanged = () => refreshThreads()
const onNewMail = (updatedMailboxes: string[]) => {
  if (
    [mailbox, mailboxIds.value.sent, mailboxIds.value.drafts].some(
      (id) => id && updatedMailboxes.includes(id),
    )
  )
    refreshThreads()
}
onMounted(() => {
  window.addEventListener('keydown', handleKeyDown)
  reloadInterval.value = setInterval(pollForChanges, 30000)
  socket.on('new_mail_created', onNewMail)
  socket.on('mail_changed', onMailChanged)
})
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown)
  if (reloadInterval.value) clearInterval(reloadInterval.value)
  socket.off('new_mail_created', onNewMail)
  socket.off('mail_changed', onMailChanged)
  dropViewUndo()
})

const mailboxInUrl = () => mailboxParam(mailbox, mailboxes.value.data)

const goToMailbox = () =>
  router.push({
    name: 'mail-mailbox',
    params: { accountId, mailbox: mailboxInUrl() },
    query: route.query,
  })

const goToThread = (threadID?: string) => {
  if (threadID)
    return router.push({
      name: 'mail-mail',
      params: { accountId, mailbox: mailboxInUrl(), threadID },
      query: route.query,
    })
}
const goToThreadByOffset = (offset: number) => {
  const next = threadByOffset(offset)
  if (next) return goToThread(next)
  loadMoreThenOpenEdge(offset, 'open')
}

const {
  swipe: threadSwipe,
  slots: threadPanes,
  holdPane: holdThreadPane,
  openPane: mailThreadRef,
  onTouchStart: onThreadTouchStart,
  onTouchMove: onThreadTouchMove,
  onTouchEnd: onThreadTouchEnd,
  onTouchCancel: onThreadTouchCancel,
} = useThreadSwipe<InstanceType<typeof MailThread>, Thread>({
  enabled: () => isMobile.value && !!threadID,
  open: () => threadID,
  byOffset: threadByOffset,
  rowOf: (id) => loadedRow(id),
  step: goToThreadByOffset,
})

const goToNextThreadOrMailbox = (excludedThreads: string[] = [], listed = threadIDs.value) => {
  const next = neighbourAfterRemoval(
    listed,
    listed.indexOf(threadID),
    (id) => !excludedThreads.includes(id),
  )
  if (next) goToThread(next)
  else goToMailbox()
}

const {
  handleSetSeen,
  handleSyncUnseen,
  setFlaggedByThreadIDs,
  handleMoveThreads,
  handleArchiveThreads,
  handleUnarchiveThreads,
  snoozeThreads,
  unsnoozeThreads,
  handleSetSpamStatus,
  handleAddThreadsToMailbox,
  handleRemoveThreadsFromMailbox,
  junkOrDeleteThreads,
  handleMailMove,
  handleMailSpam,
  handleMailDelete,
  setFlaggedSubmit,
  selectedRows,
  moveToOptions,
  folderOptions,
  showMoveTo,
  showJunkOrDeleteThreads,
  junkOrDeleteThreadsOptions,
} = useThreadActions({
  scope,
  rows: threadRows,
  mailbox: computed(() => mailbox),
  threadID: computed(() => threadID),
  selections,
  mailThreadRef,
  resetThreads,
  syncAfterAction,
  removeThreadsFromList,
  restoreThreadsToList,
  refillIfEmpty,
  goToMailbox,
  goToNextThreadOrMailbox,
})

const threadDrag = useThreadDrag()
onMounted(() => threadDrag.setMoveHandler(handleMoveThreads))
onUnmounted(() => threadDrag.setMoveHandler(null))

const startThreadDrag = (thread: Thread, e: DragEvent) => {
  const dragged = selections.value.includes(thread.thread_id) ? selectedRows.value : [thread]
  threadDrag.start(
    dragged.map((t) => t.thread_id),
    commonMailboxIds(dragged),
    e,
  )
}

const crossAccountSetSeen = (mail: Thread, seen: boolean) => {
  if (mail.seen === (seen ? 1 : 0)) return
  mail.seen = seen ? 1 : 0
  client
    .mutation(api.mail.messages.seen, {
      account: mail.account,
      ids: [mail.id],
      seen,
    })
    .then(() => mailboxes.value.refetch().catch(() => {}))
    .catch((error) => {
      mail.seen = seen ? 0 : 1
      raiseError(error)
    })
}
const crossAccountSetFlagged = (mail: Thread, flagged: boolean) => {
  if (mail.flagged === (flagged ? 1 : 0)) return
  mail.flagged = flagged ? 1 : 0
  client
    .mutation(api.mail.messages.flag, {
      account: mail.account,
      ids: [mail.id],
      flagged,
    })
    .catch((error) => {
      mail.flagged = flagged ? 0 : 1
      raiseError(error)
    })
}
const crossAccountMoveOut = (
  mail: Thread,
  target: string | undefined,
  loading: string,
  success: string,
  missing: string,
) => {
  if (!target) return raiseToast(missing, 'error')
  raisePromiseToast(
    () =>
      client
        .mutation(api.mail.messages.move, {
          account: mail.account,
          ids: [mail.id],
          mailbox: target,
          clear_junk: true,
        })
        .then(() => resetThreads(false)),
    loading,
    success,
  )
}

const rowSetSeen = (mail: Thread, seen: boolean) =>
  isAllAccountsSearch.value
    ? crossAccountSetSeen(mail, seen)
    : handleSetSeen({
        [Number(seen)]: [mail.thread_id],
      })

const rowSetFlagged = (mail: Thread, flagged: boolean) =>
  isAllAccountsSearch.value
    ? crossAccountSetFlagged(mail, flagged)
    : setFlaggedByThreadIDs([mail.thread_id], flagged)

const rowArchive = (mail: Thread) => {
  if (isAllAccountsSearch.value)
    return crossAccountMoveOut(
      mail,
      mail.archive,
      __('Archiving…'),
      __('Conversation archived'),
      __('No Archive folder for this account'),
    )
  return handleArchiveThreads([mail.thread_id])
}

const rowTrash = (mail: Thread) => {
  if (isAllAccountsSearch.value)
    return crossAccountMoveOut(
      mail,
      mail.trash,
      __('Moving to Trash…'),
      __('Conversation moved to Trash'),
      __('No Trash folder for this account'),
    )
  return handleMoveThreads({ [mailboxIds.value.trash]: [mail.thread_id] })
}

const stackIDs = (threads: Thread[]) => threads.map((t) => t.thread_id)
const stackSetSeen = (threads: Thread[], seen: boolean) =>
  handleSetSeen({
    [Number(seen)]: stackIDs(threads),
  })
const stackArchive = (threads: Thread[]) => handleArchiveThreads(stackIDs(threads))
const stackTrash = (threads: Thread[]) =>
  handleMoveThreads({
    [mailboxIds.value.trash]: stackIDs(threads),
  })
const stackDelete = (threads: Thread[]) => junkOrDeleteThreads(stackIDs(threads), false)
const showEmptyMailbox = ref(false)
const emptyMailbox = useMutation(api.mail.mailboxes.empty)
async function emptyMailboxSubmit() {
  const input: InputOf<typeof api.mail.mailboxes.empty> = {
    account: viewedAccount.value,
    mailbox,
  }
  await emptyMailbox.run(input)
  raiseToast(__('{0} emptied', [mailboxName.value]))
  resetThreads()
}
const emptyMailboxCount = computed(() => mailboxObj.value?.total_emails ?? 0)
const emptyMailboxOptions = computed(() => ({
  title: __('Empty {0}?', [mailboxName.value]),
  message:
    emptyMailboxCount.value > 1
      ? __('All {0} messages in {1} are deleted permanently. This can’t be undone.', [
          emptyMailboxCount.value,
          mailboxName.value,
        ])
      : __('Everything in {0} is deleted permanently. This can’t be undone.', [mailboxName.value]),
  icon: 'lucide-alert-triangle',
  theme: 'red' as const,
  actions: [
    { label: __('Cancel'), variant: 'subtle' as const },
    {
      label: __('Delete forever'),
      variant: 'solid' as const,
      theme: 'red' as const,
      onClick: () => {
        emptyMailboxSubmit()
        showEmptyMailbox.value = false
      },
    },
  ],
}))

const mailboxName = computed(() => {
  switch (mailbox) {
    case 'starred':
      return __('Starred')
    case 'search':
      return __('Search')
    default:
      return mailboxObj.value?._name ?? ''
  }
})
const unreadThreads = computed(() =>
  shownUnread(mailboxObj.value?.role, mailboxObj.value?.unread_threads),
)
const unreadThreadsPrefix = computed(() => (unreadThreads.value ? `(${unreadThreads.value})` : ''))
const loadedRow = (id?: string) => threadRows.value?.find((t: Thread) => t.thread_id === id)
const currentThread = computed(() => loadedRow(threadID))
usePageTitle(() =>
  threadID ? '' : appDocumentTitle(`${unreadThreadsPrefix.value} ${mailboxName.value}`, 'Mail'),
)
const title = computed(() => {
  if (selections.value.length) return __('{0} selected', [String(selections.value.length)])
  if (mailbox === 'search') return searchResultsLabel.value
  return filterTitle.value
})

const { cards: categoryCards, ready: categoryCardsReady } = useCategoryCards(
  () => mailbox === mailboxIds.value.inbox && 'account',
  () => inboxTabs.value,
)
</script>

<style scoped>
.checkbox-hitbox:hover :deep(input[type='checkbox']) {
  @apply shadow-sm;
  border-color: var(--outline-gray-7);
}
</style>
