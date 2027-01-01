<template>
  <PhoneTitleHeader
    v-if="isMobile"
    :with-back="!!inboxTab && inboxTab !== 'primary'"
    :menu-area="!inboxTab || inboxTab === 'primary' ? 'mail' : undefined"
    :title="inboxTab && inboxTab !== 'primary' ? tabName(inboxTab) : folderLabel"
    @back="router.push(routeForTab('primary'))"
  >
    <template v-if="clearScope" #actions>
      <div class="mr-2.5 flex items-center">
        <ClearListMenu
          :scope="clearScope"
          :empty="listState === 'empty'"
          :target="{ folder }"
          :inbox="folder === INBOX_FOLDER && (!inboxTab || inboxTab === 'primary')"
        />
      </div>
    </template>
  </PhoneTitleHeader>

  <PageHeader class="hidden sm:flex">
    <div class="flex h-12 min-w-0 flex-1 items-center space-x-2 py-2.5">
      <Breadcrumbs
        v-if="!inboxTab"
        :items="[{ label: folderLabel, route: unifiedFolderRoute(folder) }]"
        class="-ml-0.5"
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
      <HeaderActions view-menu :inbox="folder === INBOX_FOLDER" />
    </div>
  </PageHeader>

  <div class="relative flex h-[calc(100dvh-3.05rem)] max-sm:min-h-0 max-sm:flex-1 max-sm:!h-auto">
    <template v-if="listFramed">
      <ThreadPane
        :thread-open="!!threadID"
        @touch-start="onThreadTouchStart"
        @touch-move="onThreadTouchMove"
        @touch-end="onThreadTouchEnd"
        @touch-cancel="onThreadTouchCancel"
      >
        <template #list>
          <PhoneListHead :into="listTop">
            <CategoryCards
              v-if="isMobile && inboxTab === 'primary'"
              :cards="categoryCards"
              :ready="categoryCardsReady"
              :route-for="routeForTab"
            />

            <MailListToolbar
              :title="title"
              :filter-options="FILTER_OPTIONS"
              :show-filter="!selections.length"
              :show-actions="!selections.length"
              :fetching="isFetching"
              @refresh="refreshThreads()"
            >
              <template v-if="!isMobile" #lead>
                <div class="mr-5">
                  <SelectAllCheckbox
                    :selected="isAllSelected"
                    :some="selections.length > 0"
                    @toggle="toggleSelectAll"
                  />
                </div>
              </template>
              <template v-if="isMobile || !selections.length" #filter>
                <ListFilterChips
                  :filter-options="FILTER_OPTIONS"
                  :filter="filter"
                  :clear="clearFilter"
                  :outline="isMobile && inboxTab === 'primary' && !categoryCardsReady"
                />
              </template>
              <template #actions>
                <ClearListMenu
                  v-if="clearScope && !selections.length && listState !== 'empty'"
                  :scope="clearScope"
                  :target="{ folder }"
                />
                <SelectActionButtons
                  v-if="selections.length"
                  :actions="selectActions"
                  :collapsed="showReadingPane"
                />
              </template>
            </MailListToolbar>
          </PhoneListHead>

          <PullToRefreshIndicator
            v-if="isMobile"
            :offset="pull.offset"
            :progress="pull.progress"
            :pulling="pull.pulling"
            :refreshing="pull.refreshing"
          />
          <div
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
              :hide-avatar="!isMobile"
              :account-label="unsavedAccountLabel(draft.account)"
              @reopen="unsaved.reopen(draft)"
              @discard="unsaved.discard(draft)"
            />
            <MailListSkeleton
              v-if="listState === 'loading'"
              :hide-avatar="!isMobile"
              :date-headers="headersVisible"
            />
            <LoadError
              v-else-if="listState === 'error'"
              :title="__('Could not load the list.')"
              :error="threads.error"
              @retry="retryList"
            />
            <div
              v-else-if="listState === 'empty' && !unsavedRows.length"
              class="text-ink-gray-5 flex flex-col items-center px-3 py-10 text-center text-p-sm sm:px-5"
            >
              <NoMails v-if="isMobile || !showReadingPane" class="text-ink-gray-2 mb-2 size-16" />
              <p>
                {{
                  filter
                    ? __('No mail matches the selected filter.')
                    : __('No mail in {0}.', [inboxCategory ? tabName(inboxCategory) : folderLabel])
                }}
              </p>
            </div>
            <div v-for="(rows, key) in groupedRows" :key="key">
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
                    v-if="!isMobile || mobileSelectionMode"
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
                <template v-for="row in rows" :key="row.key">
                  <StackListItem
                    v-if="row.type === 'stack'"
                    :drafts="folder === 'drafts'"
                    :threads="row.threads"
                    :expanded="row.expanded"
                    :selection-mode="mobileSelectionMode"
                    :is-selected="isStackSelected(row.threads.map(threadKey))"
                    :hide-avatar="!isMobile"
                    :account-label="store.accountLabel(row.threads[0].account_name)"
                    :class="rowClasses(row)"
                    :data-row-key="row.key"
                    :unarchive="true"
                    @toggle="toggleStack(row)"
                    @set-seen="(seen: boolean) => setThreadsSeen(row.threads, seen)"
                    @archive-threads="archiveThreads(row.threads)"
                    @unarchive-threads="unarchiveThreads(row.threads)"
                    @trash-threads="trashThreads(row.threads)"
                    @delete-threads="confirmDelete(row.threads)"
                    @set-selected="
                      (selected: boolean) => toggleSelect(row.threads.map(threadKey), selected)
                    "
                  />
                  <MailListItem
                    v-else
                    :mailbox="row.thread.view_mailbox || ''"
                    :drafts="folder === 'drafts'"
                    :account-id="row.thread.account"
                    :account-label="store.accountLabel(row.thread.account_name)"
                    :mail="row.thread"
                    :unsaved="unsaved.unsavedIn(row.thread)"
                    @open-unsaved="reopenUnsavedIn(row.thread)"
                    :is-selected="selections.includes(threadKey(row.thread))"
                    :selection-mode="mobileSelectionMode"
                    :screened="screener.isScreened(row.thread)"
                    :pinnable="folder === INBOX_FOLDER"
                    :outgoing="isOutgoingFolder"
                    :thread-route-name="UNIFIED_THREAD_ROUTE"
                    :hide-avatar="!isMobile"
                    :hide-sender="row.inStack"
                    :class="rowClasses(row)"
                    :data-row-key="row.key"
                    :unarchive="true"
                    @set-pinned="(pinned: boolean) => pinThreads([row.thread], pinned)"
                    @set-seen="(seen: boolean) => handleSetSeen(row.thread, seen)"
                    @archive-thread="handleArchive(row.thread)"
                    @unarchive-thread="handleUnarchive(row.thread)"
                    @trash-thread="handleTrash(row.thread)"
                    @delete-thread="confirmDelete([row.thread])"
                    @set-flagged="(flagged: boolean) => handleSetFlagged(row.thread, flagged)"
                    @set-selected="
                      (selected: boolean) => toggleSelect([threadKey(row.thread)], selected)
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
          </div>
        </template>

        <template v-if="openRow || !threadID">
          <MailThread
            v-for="pane in threadPanes"
            :key="pane.key"
            :ref="holdThreadPane(pane)"
            :swipe="threadSwipe"
            :beside="pane.beside"
            :account="pane.row?.account"
            :mailbox="pane.row?.view_mailbox || ''"
            :thread-i-d="pane.row?.thread_id ?? threadID"
            :threads="headerThreadIDs"
            :can-go-next="canGoNext"
            :listed="pane.row"
            :account-address="store.accountAddress(pane.row?.account_name)"
            :returned="!!pane.row?.returned"
            :no-reply="!!pane.row?.no_reply"
            :snoozed-at="pane.row?.snoozed_at"
            :returned-at="pane.row?.returned_at"
            @reload-mails="reloadPaneThread()"
            @set-seen="(seen: boolean) => handleSetSeen(openRow!, seen, seen)"
            @set-flagged="
              (ids: string[], flagged: boolean) => handleSetFlagged(openRow!, flagged, ids)
            "
            @set-pinned="
              (ids: string[], pinned: boolean, folder: string) =>
                pinMails(openRow!.account!, ids, pinned, folder)
            "
            @snooze-thread="(until: string) => snoozeTo([openRow!], until)"
            @unsnooze-thread="unsnoozeThreads([openRow!])"
            @clear-returned="clearReturned([openRow!])"
            @move-thread="(mailboxId: string) => moveOpenThread(mailboxId)"
            @delete-thread="
              isTrashFolder || folder === 'drafts'
                ? confirmDelete([openRow!])
                : handleTrash(openRow!)
            "
            @archive-thread="handleArchive(openRow!)"
            @unarchive-thread="handleUnarchive(openRow!)"
            @sync-unseen="handleSyncUnseen"
            @add-thread-to-mailbox="handleAddToMailbox"
            @remove-thread-from-mailbox="handleRemoveFromMailbox"
            @set-spam-status="handleSetSpamStatus"
            @move-mail="handleMailMove"
            @mark-mail-spam="handleMailSpam"
            @delete-mail="handleMailDelete"
            @prev-thread="stepOpenThread(-1)"
            @next-thread="stepOpenThread(1)"
          />
        </template>
        <div v-else-if="listState === 'loading'" class="flex h-full flex-col overflow-hidden">
          <ThreadHeader :thread="[]" :threads="[]" threads-loading />
          <MailThreadSkeleton />
        </div>
      </ThreadPane>
    </template>

    <LoadError
      v-else-if="listState === 'error'"
      class="w-full"
      :title="__('Could not load the list.')"
      :error="threads.error"
      @retry="retryList"
    />

    <div v-else class="text-ink-gray-5 flex w-full flex-col items-center justify-center">
      <NoMails class="text-ink-gray-2 mb-2 h-16 w-16" />
      <p>{{ __('No mail in {0}.', [folderLabel]) }}</p>
      <Button
        class="mt-3"
        variant="ghost"
        :label="__('Refresh')"
        :disabled="isFetching"
        @click="refreshThreads()"
      >
        <template #prefix>
          <span class="lucide-refresh-cw icon" aria-hidden="true" />
        </template>
      </Button>
    </div>
  </div>

  <AdaptiveDialog v-model:open="showDelete" v-bind="deleteOptions" />
  <SnoozeMenu
    v-model:open="showSnooze"
    v-model:picking="pickingSnooze"
    :current="snoozedUntilOf(snoozing)"
    @pick="(until: string) => snoozeTo(snoozing, until)"
  />
  <MobileSelectionBar
    :open="mobileSelectionMode"
    :actions="selectActions"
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
  inject,
  onMounted,
  onScopeDispose,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client, useInfiniteQuery } from '@/api'
import ClearListMenu from '@/apps/mail/components/ClearListMenu.vue'
import HeaderActions from '@/apps/mail/components/HeaderActions.vue'
import NoMails from '@/apps/mail/components/Icons/NoMails.vue'
import InboxHeaderTabs from '@/apps/mail/components/InboxHeaderTabs.vue'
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
import MailThreadSkeleton from '@/apps/mail/components/MailThreadSkeleton.vue'
import CategoryCards from '@/apps/mail/components/mobile/CategoryCards.vue'
import PhoneListHead from '@/apps/mail/components/mobile/PhoneListHead.vue'
import PullToRefreshIndicator from '@/apps/mail/components/PullToRefreshIndicator.vue'
import SnoozeMenu from '@/apps/mail/components/SnoozeMenu.vue'
import StackListItem from '@/apps/mail/components/StackListItem.vue'
import ThreadHeader from '@/apps/mail/components/ThreadHeader.vue'
import ThreadPane from '@/apps/mail/components/ThreadPane.vue'
import UnsavedDraftRow from '@/apps/mail/components/UnsavedDraftRow.vue'
import { byLatestMail, useCategoryCards } from '@/apps/mail/composables/useCategoryCards'
import { listScope } from '@/apps/mail/composables/useClearList'
import { useClearReturned } from '@/apps/mail/composables/useClearReturned'
import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'
import { useConversationPrefetch } from '@/apps/mail/composables/useConversationPrefetch'
import { setAsideDraftCopies } from '@/apps/mail/composables/useDraftRecovery'
import { tabName, useInboxTabs } from '@/apps/mail/composables/useInboxTabs'
import { useKeptRead } from '@/apps/mail/composables/useKeptRead'
import { useListRows, type NavRow } from '@/apps/mail/composables/useListRows'
import { useListSelection } from '@/apps/mail/composables/useListSelection'
import { useMailRemoval } from '@/apps/mail/composables/useMailRemoval'
import { listPageLength, usePaginatedThreads } from '@/apps/mail/composables/usePaginatedThreads'
import { usePullToRefresh } from '@/apps/mail/composables/usePullToRefresh'
import { useRestoredRows } from '@/apps/mail/composables/useRestoredRows'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { useThreadPin } from '@/apps/mail/composables/useThreadPin'
import { useThreadSwipe } from '@/apps/mail/composables/useThreadSwipe'
import { useUnsavedDrafts } from '@/apps/mail/composables/useUnsavedDrafts'
import { userStore } from '@/apps/mail/stores/user'
import type { Mail, MailboxData, MailCopy, Thread, UnifiedFolder } from '@/apps/mail/types'
import {
  afterLanding,
  afterUndos,
  commitAfterUndo,
  isMac,
  raiseError,
  raiseOptimisticToast,
  raisePerAccountToast,
  shouldIgnoreKeypress,
  undoOnClick,
  type ToastTiming,
} from '@/apps/mail/utils'
import { useAccountScope } from '@/apps/mail/utils/accountScope'
import {
  useDiscardingDrafts,
  useListReload,
  useMobileSelection,
  useReadingPane,
  useScreenSize,
  useUndo,
} from '@/apps/mail/utils/composables'
import {
  actingOn,
  actLong,
  actOnConversations,
  isLong,
  undoActed,
  type Acted,
  type ConversationAction,
} from '@/apps/mail/utils/conversationActs'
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
import { mailCopies, mailCopyIds } from '@/apps/mail/utils/mailCopies'
import { isLeavingList, isLocked, onRunSettled } from '@/apps/mail/utils/runningActs'
import { selectActions as buildSelectActions } from '@/apps/mail/utils/selectActions'
import { snoozeChoices, snoozedMessage } from '@/apps/mail/utils/snoozeTimes'
import { closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'
import { threadRow } from '@/apps/mail/utils/threadRows'
import { timeMenuOptions } from '@/apps/mail/utils/timeMenuOptions'
import {
  INBOX_FOLDER,
  STARRED_FOLDER,
  UNIFIED_ROUTE,
  UNIFIED_THREAD_ROUTE,
  unifiedFolderLabel,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { deleteForeverOptions } from '@/apps/mail/utils/useThreadActions'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import { appDocumentTitle, usePageTitle } from '@/platform/page-meta'
import { hidePhoneBarsOnScroll } from '@/platform/phone-chrome'
import PhoneTitleHeader from '@/platform/phone-chrome/PhoneTitleHeader.vue'
import { translate as __ } from '@/platform/translation'

const { isMobile } = useScreenSize()
const { listReloadRequest, rowReloadRequest } = useListReload()
const showReadingPane = useReadingPane()

const screener = useScreener()

defineOptions({
  inheritAttrs: false,
})
const { folder, accountId, threadID } = defineProps<{
  folder: string
  accountId?: string
  threadID?: string
}>()
const route = useRoute()
const router = useRouter()
const socket = inject('$socket')
const store = userStore()

const folderLabel = computed(() => unifiedFolderLabel(folder, store.unifiedFolders.data))

const isTrashFolder = computed(() => folder === 'trash')
const isJunkFolder = computed(() => folder === 'junk')

const isOutgoingFolder = computed(() => folder === 'sent' || folder === 'drafts')

const threadKey = (thread: Thread) => `${thread.account}:${thread.thread_id}`
const rowKeys = (row: NavRow): string[] =>
  row.type === 'thread'
    ? [threadKey(row.thread)]
    : row.type === 'stack'
      ? row.threads.map(threadKey)
      : (getGroupThreads(row.dateKey) ?? [])

const openKey = computed(() => (accountId && threadID ? `${accountId}:${threadID}` : undefined))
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
  query: () => threads,
  rows: () => threadRows.value,
  openThreadID: () => openKey.value,
  onEdgeThread: (key, action) => (action === 'open' ? openThread(key) : focusOnThread(key)),
  threadKey,
  fillProgress: () => visibleThreadCount.value,
  framed: () =>
    !!inboxTab.value || !!filter.value || filterChanged.value || !!unsavedRows.value.length,
  refreshesFirst: () => true,
})
const unsaved = useUnsavedDrafts({
  user: () => store.userResource.data?.name,
  accounts: () =>
    folder === 'drafts' ? (store.userResource.data?.accounts ?? []).map(({ id }) => id) : [],
  rows: () => threadRows.value,
})
const reopenUnsavedIn = (row: Thread) => {
  const draft = unsaved.unsavedIn(row)
  if (draft) unsaved.reopen(draft)
}
const unsavedRows = computed(() => (filter.value ? [] : unsaved.unlisted.value))
const unsavedAccountLabel = (account: string) =>
  store.accountLabel(store.userResource.data?.accounts?.find(({ id }) => id === account)?._name)
hidePhoneBarsOnScroll(mailListRef, { showOn: useMobileSelection().isMobileSelectionActive })
const listTop = ref<HTMLElement | null>(null)

const {
  filter,
  changed: filterChanged,
  FILTER_OPTIONS,
  filterTitle: title,
  reloadFilter,
  clear: clearFilter,
} = useListFilter({
  onChange: () => resetThreads(),
  starrable: () => folder !== STARRED_FOLDER && !isTrashFolder.value,
  screenable: () =>
    folder === INBOX_FOLDER && !!store.userResource.data?.accounts?.some((a) => a.enable_screening),
  drafts: () => folder === 'drafts',
})

const {
  tabs: inboxTabs,
  active: inboxTab,
  category: inboxCategory,
  known: inboxTabsKnown,
  routeFor: routeForTab,
} = useInboxTabs(
  () => folder === INBOX_FOLDER && 'unified',
  () => unifiedFolderRoute(folder),
  () => {
    reloadFilter()
    resetThreads()
  },
)
const clearScope = computed(() =>
  folder === STARRED_FOLDER || isOutgoingFolder.value || isTrashFolder.value || isJunkFolder.value
    ? undefined
    : listScope(inboxCategory.value, folderLabel.value, filter.value),
)

const pageLength = listPageLength()
const threads = useInfiniteQuery(api.mail.unified.threads, () =>
  inboxTabsKnown.value
    ? { folder, limit: pageLength, filter_by: filter.value, category: inboxCategory.value }
    : false,
)
const {
  isDiscarding: isDiscardingDraft,
  withoutHeldDrafts,
  holdDraft,
  releaseDraft,
} = useDiscardingDrafts()
const keptRead = useKeptRead({
  filtering: () => !!filter.value?.split(',').includes('unread'),
  scope: () => [folder, filter.value, inboxTab.value],
  key: threadKey,
})
const restoredRows = useRestoredRows({
  key: threadKey,
  scope: () => [folder, filter.value, inboxTab.value],
  reread: () => refreshList(),
})
const builtRows = new WeakMap<object, Thread>()
const builtRow = (row: Parameters<typeof threadRow>[0]): Thread => {
  const built = builtRows.get(row) ?? threadRow(row, store.accountId)
  builtRows.set(row, built)
  return built
}
const threadRows = computed(() =>
  restoredRows.withRestored(
    keptRead.withKept(
      threads.rows
        .map(builtRow)
        .filter((row) => !isLeavingList(row.account, folder, row.thread_id))
        .filter((row) => !isDiscardingDraft(row, { inDrafts: folder === 'drafts' }))
        .map(withoutHeldDrafts),
    ),
  ),
)
const lockedKeys = computed(
  () => new Set((threadRows.value ?? []).filter(isLocked).map((t: Thread) => threadKey(t))),
)
watch(threadRows, keptRead.keep)
const retryList = () => void refetchThreads()

const refreshCounts = () => void store.refreshCounts()

const resetThreads = () => {
  collapsedGroups.value = []
  expandedStacks.value = new Set()
  resetSelections()
  void refetchThreads()
  refreshCounts()
}

const refreshThreads = (reloadCounts = true) =>
  Promise.all([refreshList(), reloadCounts && store.refreshCounts()])

watch(useScreener().version, () => refreshThreads(false))

watch(listReloadRequest, () => refreshThreads())
onScopeDispose(onRunSettled(() => refreshThreads()))
watch(rowReloadRequest, (request) => {
  if (threadRows.value.some((row) => row.thread_id === request?.threadId)) refreshThreads()
})

const reloadPaneThread = () => refreshThreads()

const {
  headersVisible,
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
  rowKey: threadKey,
  threadKey,
  stackingEnabled: () => !isOutgoingFolder.value && folder !== STARRED_FOLDER,
  pinsLead: () => folder === INBOX_FOLDER,
  hasMore: () => canGoNext.value,
  openThreadID: () => openKey.value,
  onOpenThreadHidden: () => closeThread(),
  container: mailListRef,
})
useConversationPrefetch({
  rows: () => threadRows.value ?? [],
  openThread: () => threadID || undefined,
  focusedThreads: () =>
    focusedRow.value?.type === 'thread' ? [focusedRow.value.thread.thread_id] : [],
  inputFor: (row) =>
    row.account
      ? { account: row.account, thread_id: row.thread_id, view: row.view_mailbox || null }
      : undefined,
})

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
const selectedRows = computed(() =>
  (threadRows.value ?? []).filter((t: Thread) => selections.value.includes(threadKey(t))),
)

const headerThreadIDs = computed(() => (threadRows.value ?? []).map((t: Thread) => t.thread_id))

const rowByKey = (key?: string) =>
  key ? (threadRows.value ?? []).find((t: Thread) => threadKey(t) === key) : undefined
const openRow = computed(() => rowByKey(openKey.value))

const {
  swipe: threadSwipe,
  slots: threadPanes,
  holdPane: holdThreadPane,
  openPane: mailThread,
  onTouchStart: onThreadTouchStart,
  onTouchMove: onThreadTouchMove,
  onTouchEnd: onThreadTouchEnd,
  onTouchCancel: onThreadTouchCancel,
} = useThreadSwipe<InstanceType<typeof MailThread>, Thread>({
  enabled: () => isMobile.value && !!threadID,
  open: () => openKey.value,
  byOffset: threadByOffset,
  rowOf: rowByKey,
  step: (offset) => stepOpenThread(offset),
})
const stepOpenThread = (offset: number) => {
  const next = threadByOffset(offset)
  if (next) return openThread(next)
  loadMoreThenOpenEdge(offset, 'open')
}

const gPrefix = useGPrefix()

const actionTarget = computed(() => {
  const key = openKey.value ?? focusedRowKey.value
  return (threadRows.value ?? []).find((t: Thread) => threadKey(t) === key)
})
const handleThreadActions = (e: KeyboardEvent, key: string) => {
  if (selections.value.length) return handleSelectionShortcut(e, key)
  const thread = actionTarget.value
  if (!thread) return false
  if (isLocked(thread)) return ['e', 'u', '!', isMac ? 'backspace' : 'delete'].includes(key)

  if (key === (isMac ? 'backspace' : 'delete')) {
    e.preventDefault()
    if (folder === 'drafts') confirmDelete([thread])
    else handleTrash(thread)
    return true
  }
  if (key === 'u') {
    e.preventDefault()
    handleSetSeen(thread, e.shiftKey)
    return true
  }
  if (key === 'e') {
    e.preventDefault()
    if (thread.can_archive) handleArchive(thread)
    else if (thread.can_unarchive) handleUnarchive(thread)
    return true
  }

  if (key === '!') {
    e.preventDefault()
    if (isJunkFolder.value) handleSetSpamStatus(false, thread)
    else if (thread.holds_received) handleSetSpamStatus(true, thread)
    return true
  }
  return false
}
const handleSelectionShortcut = (e: KeyboardEvent, key: string) => {
  const action = {
    [isMac ? 'backspace' : 'delete']:
      isTrashFolder.value || folder === 'drafts' ? deleteSelected : trashSelected,
    u: () => setThreadsSeen(takeSelected(), e.shiftKey),
    e: () => {
      const rows = selectedRows.value
      if (rows.some((t) => t.can_archive)) archiveSelected()
      else if (rows.some((t) => t.can_unarchive)) unarchiveThreads(takeSelected())
    },
    '!': () => setThreadsSpam(takeSelected(), !isJunkFolder.value),
  }[key]
  if (!action) return false
  e.preventDefault()
  action()
  return true
}
const handleKeyDown = (e: KeyboardEvent) => {
  if (!e.key) return
  const key = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && key === 'a' && !shouldIgnoreKeypress(e, true)) {
    e.preventDefault()
    gPrefix.disarm()
    return toggleSelectAll(true)
  }
  if (shouldIgnoreKeypress(e)) return

  if (key === 'escape') {
    e.preventDefault()
    if (selections.value.length) return resetSelections()
    if (threadID) {
      showCursor()
      return closeThread()
    }
    focusedRowKey.value = undefined
    return
  }
  if (key === 'enter') {
    if (!focusedRowKey.value) return
    e.preventDefault()
    return activateFocusedRow()
  }

  if (key === 'g') {
    e.preventDefault()
    const intent = gPrefix.press(e.shiftKey)
    if (intent === 'first') return goToEdge(0)
    if (intent === 'last') return goToEdge(-1)
    return
  }
  if (gPrefix.armed.value) {
    gPrefix.disarm()
    return
  }
  if (handleThreadActions(e, key)) return
  if (!isNavigationKey(key)) return
  e.preventDefault()
  const offset = navigationOffset(key)
  const from = focusedRow.value ? rowKeys(focusedRow.value) : []
  if (threadID) {
    const to = threadByOffset(offset)
    stepOpenThread(offset)
    moveCursor(from, to ? [to] : [], e.shiftKey)
    return
  }

  const rows = navigableRows.value
  const next = stepFromKey(rows, focusedRowKey.value, offset)
  if (next) {
    focusRow(next)
    moveCursor(from, rowKeys(next), e.shiftKey)
    return
  }
  if (hasCursor(rows, focusedRowKey.value)) loadMoreThenOpenEdge(offset, 'focus')
}

const activateFocusedRow = () => {
  const row = focusedRow.value
  if (!row) return
  if (row.type === 'thread') return openThread(threadKey(row.thread))
  if (row.type === 'stack') return toggleStack(row)
  if (!isLastGroup(row.dateKey)) toggleGroupCollapse(row.dateKey)
}

watch(openKey, (key) => key && revealThread(key), {
  immediate: true,
})

const goToEdge = (index: number) => {
  if (threadID) {
    const next = threadIDs.value.at(index)
    return next && openThread(next)
  }
  focusRow(navigableRows.value.at(index))
}
const openThread = (key: string) => {
  const row = (threadRows.value ?? []).find((t: Thread) => threadKey(t) === key)
  if (!row) return
  return router.push({
    name: UNIFIED_THREAD_ROUTE,
    params: { folder, accountId: row.account, threadID: row.thread_id },
    query: route.query,
  })
}

const moveOpenThread = (mailboxId: string) => {
  const row = openRow.value
  if (row) fileThreads([row], 'move', { target: mailboxId })
}

watch(groupedRows, topUpIfShort)

const actIn = (
  account: string,
  rows: Thread[],
  action: ConversationAction,
  options: {
    mailbox?: string | null
    until?: string
    leaves?: string | null
    screen_action?: 'Spam' | 'Accepted' | null
  } = {},
) => {
  const view = folder === STARRED_FOLDER ? 'starred' : (rows[0]?.view_mailbox ?? '')
  return actOnConversations(
    { account, view, ...actingOn(view, rows), action, ...options },
    rows.reduce((sum, row) => sum + row.message_count, 0),
  )
}
const draftIdsOf = (threads: Thread[]) => threads.flatMap((t) => t.draft_ids)
const actedLongly = (
  threads: Thread[],
  action: ConversationAction,
  options: { mailbox?: string | null; until?: string; screen_action?: 'Spam' | 'Accepted' | null },
  told: { done: string; undone?: string } | null,
) => {
  const [first] = threads
  if (!first || threads.some((t) => t.account !== first.account)) return false
  const view = folder === STARRED_FOLDER ? 'starred' : (first.view_mailbox ?? '')
  const messages = threads.reduce((sum, row) => sum + row.message_count, 0)
  if (!isLong(action, view, messages)) return false
  void actLong(
    { account: first.account, view, ...actingOn(view, threads), action, ...options },
    messages,
    told,
    (end, reread) => {
      refreshCounts()
      const open = openKey.value
      const moved = threads.map(threadKey)
      if (end !== 'done' || !open || !moved.includes(open)) return
      const listed = threadIDs.value
      void reread.then(() => {
        if (openKey.value !== open || threadIDs.value.includes(open)) return
        goToNextThreadOrClose(moved, listed)
      })
    },
  )
  return true
}

const handleSyncUnseen = () => {
  const thread = openRow.value
  if (!thread) return
  thread.seen = 0
  refreshCounts()
}

const syncFolderTag = (mailboxId: string, add: boolean) => {
  const mb = paneScope.mailboxes.value.data?.find((m: MailboxData) => m.id === mailboxId)
  const thread = openRow.value
  if (!mb || !thread) return
  const entry = {
    mailbox: mb.name,
    mailbox_id: mb.id,
    mailbox_name: mb._name,
  }
  const without = <T extends { mailbox_id: string }>(folders: T[]) =>
    folders.filter((m) => m.mailbox_id !== mailboxId)
  if (add) {
    if (!thread.mailboxes.some((m) => m.mailbox_id === mailboxId))
      thread.mailboxes.push({ ...entry })
    if (!thread.filed_in.some((m) => m.mailbox_id === mailboxId)) thread.filed_in.push({ ...entry })
    if (!thread.folder_ids.includes(mailboxId)) thread.folder_ids.push(mailboxId)
  } else {
    if (thread.mailboxes.length > 1) thread.mailboxes = without(thread.mailboxes)
    thread.filed_in = without(thread.filed_in)
    thread.folder_ids = thread.folder_ids.filter((id) => id !== mailboxId)
  }
  mailThread.value?.syncMailboxMembership(mailboxId, add)
}
const changeFolder = (mailboxId: string, add: boolean) => {
  const thread = openRow.value
  if (!thread) return
  const folderOf = folderName(mailboxId)
  const named = folderOf ?? ''
  const told = add
    ? { done: __('Added to {0}', [named]), undone: __('Removed from {0}', [named]) }
    : { done: __('Removed from {0}', [named]), undone: __('Added back to {0}', [named]) }
  const action = add ? 'add_to_folder' : 'remove_from_folder'
  if (actedLongly([thread], action, { mailbox: mailboxId }, told)) return
  syncFolderTag(mailboxId, add)
  const forward = actIn(thread.account, [thread], add ? 'add_to_folder' : 'remove_from_folder', {
    mailbox: mailboxId,
  }).catch((error) => {
    syncFolderTag(mailboxId, !add)
    throw error
  })
  const removed = folderOf
    ? __('Conversation removed from {0}', [folderOf])
    : __('Conversation removed from folder')
  const undoAction = afterLanding(forward, () => {
    syncFolderTag(mailboxId, !add)
    raiseOptimisticToast(forward.then(undoActed).then(refreshCounts), {
      onClick: add ? removed : __('Conversation added back'),
    })
  })
  setUndoAction(undoAction)
  const added = folderOf
    ? __('Conversation added to {0}', [folderOf])
    : __('Conversation added to folder')
  raiseOptimisticToast(forward, { onClick: add ? added : removed }, undoAction)
}
const handleAddToMailbox = (mailboxId: string) => changeFolder(mailboxId, true)
const handleRemoveFromMailbox = (mailboxId: string) => changeFolder(mailboxId, false)
const handleSetSpamStatus = (spam: boolean, target?: Thread) => {
  const thread = target ?? openRow.value
  if (thread)
    fileThreads([thread], spam ? 'junk' : 'not_junk', { screenAction: spam ? null : 'Accepted' })
}

const { setUndoAction, retireUndoAction } = useUndo()
const { runMailRemoval } = useMailRemoval({
  row: () => openRow.value,
  mailThreadRef: mailThread,
  onEmptied: () => closeThread(),
  removeRow: (_mail, thread) => {
    if (thread) keptRead.release([threadKey(thread)])
    const at = keptRead.current()
    return () => {
      if (thread) keptRead.restore([thread], at)
      refreshThreads()
    }
  },
})

const paneScope = useAccountScope(() => openRow.value?.account)
const folderName = (mailboxId: string) =>
  paneScope.mailboxes.value.data?.find((m: MailboxData) => m.id === mailboxId)?._name
const undoMail = (mail: Mail, account: string | undefined, undoSuccess: string) => {
  const snapshots = mailCopies(mail).map(mailSnapshot)
  return {
    undoReq: () => restoreMails(account!, snapshots),
    undoSuccess,
  }
}
const fileMail = (mail: Mail, account: string | undefined, action: Filing, target?: string) => {
  if (!account) return Promise.reject(new Error(__('Conversation is no longer in the list.')))
  const input = {
    account,
    ids: mailCopyIds(mail),
    action,
    mailbox: target ?? null,
    screen_action: action === 'not_junk' ? ('Accepted' as const) : null,
  }
  return client.mutation(api.mail.messages.file, input, afterUndos)
}
const handleMailMove = (mail: Mail, target: string) => {
  const account = openRow.value?.account
  const folder = folderName(target)
  runMailRemoval(
    mail,
    () => fileMail(mail, account, 'move', target),
    folder ? __('Mail moved to {0}', [folder]) : __('Mail moved'),
    undoMail(mail, account, __('Mail moved back')),
  )
}
const handleMailSpam = (mail: Mail, spam: boolean) => {
  const account = openRow.value?.account
  runMailRemoval(
    mail,
    () => fileMail(mail, account, spam ? 'junk' : 'not_junk'),
    spam ? __('Mail marked as Junk') : __('Mail marked as Not Junk'),
    undoMail(mail, account, __('Mail marked as {0}', [spam ? __('Not Junk') : __('Junk')])),
  )
}
const handleMailDelete = (mail: Mail) =>
  runMailRemoval(
    mail,
    () =>
      client.mutation(api.mail.messages.delete, {
        names: [mail.name],
      }),
    __('Mail deleted'),
  )
const closeThread = () =>
  router.push({ name: UNIFIED_ROUTE, params: { folder }, query: route.query })
const handleSetSeen = (thread: Thread, seen: boolean, silent = false) => {
  if (seen) closeThreadNotifications(router, thread.account, [thread.thread_id])
  if (thread.seen === (seen ? 1 : 0)) return
  const markedAs = __('Marked as {0}', [seen ? __('read') : __('unread')])
  if (
    actedLongly(
      [thread],
      seen ? 'read' : 'unread',
      {},
      silent
        ? null
        : {
            done: markedAs,
            undone: __('Changes undone'),
          },
    )
  )
    return

  if (!seen && openKey.value === threadKey(thread)) closeThread()
  const applySeen = (value: 0 | 1) => (thread.seen = value)
  applySeen(seen ? 1 : 0)
  const request = actIn(thread.account, [thread], seen ? 'read' : 'unread')
    .then(refreshCounts)
    .catch((error) => {
      applySeen(seen ? 0 : 1)
      throw error
    })
  if (silent) return void request.catch(() => {})
  raiseOptimisticToast(request, {
    onClick: __('Conversation marked as {0}', [seen ? __('read') : __('unread')]),
  })
}

const handleSetFlagged = (thread: Thread, flagged: boolean, ids?: string[]) => {
  const rowChanged = !ids || ids.includes(thread.id)
  const applyRow = (value: 0 | 1) => {
    if (rowChanged) thread.flagged = value
  }
  let reached = ids ?? []
  const applyPane = (value: boolean) => {
    if (openKey.value === threadKey(thread)) mailThread.value?.syncFlagged(reached, value)
  }
  applyRow(flagged ? 1 : 0)
  applyPane(flagged)
  const sent = ids
    ? client.mutation(api.mail.messages.flag, { account: thread.account, ids, flagged })
    : actIn(thread.account, [thread], flagged ? 'star' : 'unstar').then((acted) => {
        reached = acted.ids
        applyPane(flagged)
      })
  sent.catch((error) => {
    applyRow(flagged ? 0 : 1)
    applyPane(!flagged)
    raiseError(error)
  })
}

const goToNextThreadOrClose = (moved: string | string[], listed = threadIDs.value) => {
  const movedKeys = new Set(Array.isArray(moved) ? moved : [moved])
  if (!openKey.value || !movedKeys.has(openKey.value)) return
  const keys = listed
  const next = neighbourAfterRemoval(
    keys,
    keys.indexOf(openKey.value),
    (key) => !movedKeys.has(key),
  )
  if (next) openThread(next)
  else closeThread()
}

const mailSnapshot = (mail: MailCopy) => ({
  id: mail.id,
  mailbox_ids: mail.mailboxes.map((m) => m.mailbox_id),
  junk: mail.junk,
})
const restoreMails = (account: string, mails: ReturnType<typeof mailSnapshot>[]) =>
  client.mutation(api.mail.messages.setFolders, { account, mails }).then(refreshCounts)

type Filing = 'archive' | 'unarchive' | 'move' | 'junk' | 'not_junk' | 'trash'
const leavesFolder = (action: Filing, thread: Thread, target?: string) => {
  if (action === 'trash') return !isTrashFolder.value
  if (folder === 'sent' || folder === STARRED_FOLDER) return false
  if (action === 'archive') return [INBOX_FOLDER, 'junk', 'trash'].includes(folder)
  if (action === 'unarchive') return folder === 'archive'
  if (action === 'junk') return !isJunkFolder.value
  if (action === 'not_junk') return isJunkFolder.value
  return target !== thread.view_mailbox
}
const fileThreads = (
  threads: Thread[],
  action: Filing,
  { target, screenAction }: { target?: string; screenAction?: 'Spam' | 'Accepted' | null } = {},
) => {
  if (!threads.length) return
  const leaves = leavesFolder(action, threads[0], target)
  if (action === 'trash' || action === 'junk') closeComposeWindowFor(draftIdsOf(threads))
  const one = threads.length === 1
  const folderOfTarget = target ? folderName(target) : undefined
  const said = () => {
    if (action === 'archive')
      return one ? __('Conversation archived') : __('Conversations archived')
    if (action === 'unarchive')
      return one ? __('Conversation unarchived') : __('Conversations unarchived')
    if (action === 'trash')
      return one ? __('Conversation moved to Trash') : __('Conversations moved to Trash')
    if (action === 'junk' || action === 'not_junk') {
      const state = action === 'junk' ? __('Junk') : __('Not Junk')
      return one
        ? __('Conversation marked as {0}', [state])
        : __('Conversations marked as {0}', [state])
    }
    return folderOfTarget
      ? one
        ? __('Conversation moved to {0}', [folderOfTarget])
        : __('Conversations moved to {0}', [folderOfTarget])
      : __('Conversation moved')
  }
  const done: ToastTiming<Acted[]> =
    action === 'archive' && !leaves
      ? {
          onAnswer: (answers) =>
            answers.some((a) => a.left_inbox) ? said() : __('Added to Archive'),
        }
      : { onClick: said() }
  const undone =
    action === 'junk'
      ? one
        ? __('Conversation marked as Not Junk')
        : __('Conversations marked as Not Junk')
      : action === 'not_junk'
        ? one
          ? __('Conversation marked as Junk')
          : __('Conversations marked as Junk')
        : one
          ? __('Conversation moved back')
          : __('Conversations moved back')
  if (
    actedLongly(
      threads,
      action,
      { mailbox: target ?? null, screen_action: screenAction ?? null },
      {
        done: said(),
        undone,
      },
    )
  )
    return
  const putBack = leaves ? leaveList(threads) : undefined
  actPerAccount(
    threads,
    (account, rows) =>
      actIn(account, rows, action, {
        mailbox: target ?? null,
        screen_action: screenAction ?? null,
        leaves: leaves ? folder : null,
      }).then((filed) => {
        if (!leaves) refreshThreads()
        return filed
      }),
    done,
    leaves ? { onClick: undone } : { onAnswer: undone },
    { putBack },
  )
}
const SNOOZED_FOLDER = 'snoozed'
const canSnooze = computed(() => [INBOX_FOLDER, 'archive', SNOOZED_FOLDER].includes(folder))
const showSnooze = ref(false)
const pickingSnooze = ref(false)
const snoozing = ref<Thread[]>([])
const snoozedUntilOf = (threads: Thread[]) =>
  (threads.length === 1 && threads[0].snoozed_until) || undefined
const askSnooze = (threads: Thread[], own = false) => {
  snoozing.value = threads
  if (own) pickingSnooze.value = true
  else showSnooze.value = true
}
const leaveList = (threads: Thread[]) => {
  const at = keptRead.current()
  restoredRows.leaving(threads, threadRows.value)
  goToNextThreadOrClose(threads.map(threadKey))
  keptRead.release(threads.map(threadKey))
  return (rows: Thread[], inverted?: Promise<unknown>) => {
    keptRead.restore(rows, at)
    if (inverted) restoredRows.hold(rows, inverted)
  }
}
const snoozeTo = (threads: Thread[], until: string) => {
  const told = { done: snoozedMessage(threads.length, until), undone: __('Moved back') }
  if (actedLongly(threads, 'snooze', { until }, told)) return
  const leaves = folder !== SNOOZED_FOLDER
  const putBack = leaves ? leaveList(threads) : undefined
  actPerAccount(
    threads,
    (account, rows) => actIn(account, rows, 'snooze', { until, leaves: leaves ? folder : null }),
    { onClick: snoozedMessage(threads.length, until) },
    leaves
      ? {
          onClick:
            threads.length === 1 ? __('Conversation moved back') : __('Conversations moved back'),
        }
      : {
          onAnswer:
            threads.length === 1 ? __('Conversation moved back') : __('Conversations moved back'),
        },
    { putBack },
  )
}
const unsnoozeThreads = (threads: Thread[]) => {
  if (!threads.length) return
  const unsnoozed =
    threads.length === 1 ? __('Conversation unsnoozed') : __('Conversations unsnoozed')
  if (actedLongly(threads, 'unsnooze', {}, { done: unsnoozed, undone: __('Moved back') })) return
  const putBack = leaveList(threads)
  actPerAccount(
    threads,
    (account, rows) => actIn(account, rows, 'unsnooze', { leaves: folder }),
    {
      onClick: threads.length === 1 ? __('Conversation unsnoozed') : __('Conversations unsnoozed'),
    },
    {
      onClick:
        threads.length === 1 ? __('Conversation moved back') : __('Conversations moved back'),
    },
    { putBack },
  )
}

const handleArchive = (thread: Thread) => fileThreads([thread], 'archive')
const handleUnarchive = (thread: Thread) => fileThreads([thread], 'unarchive')
const handleTrash = (thread: Thread) => fileThreads([thread], 'trash')

const byAccount = (threads: Thread[]) => {
  const groups = new Map<string, Thread[]>()
  threads.forEach((t) => groups.set(t.account, [...(groups.get(t.account) ?? []), t]))
  return [...groups.entries()]
}
const perAccount = (
  threads: Thread[],
  request: (account: string, rows: Thread[]) => Promise<unknown>,
) => Promise.all(byAccount(threads).map(([account, rows]) => request(account, rows)))

const actPerAccount = (
  threads: Thread[],
  request: (account: string, rows: Thread[]) => Promise<Acted>,
  done: ToastTiming<Acted[]>,
  undoSuccess: ToastTiming,
  {
    putBack,
  }: {
    putBack?: (rows: Thread[], inverted?: Promise<unknown>) => void
  } = {},
) => {
  const groups = byAccount(threads)
  const settled = Promise.allSettled(groups.map(([account, rows]) => request(account, rows)))
  const landed = settled.then((results) =>
    results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : [])),
  )
  let undone = false
  const undoAction = undoOnClick(
    landed,
    (inverted) => {
      undone = true
      putBack?.(threads, inverted)
      raiseOptimisticToast(inverted, undoSuccess)
    },
    () =>
      landed
        .then((acted) => Promise.all(acted.map(undoActed)))
        .then(refreshCounts)
        .then(() => {
          if (!putBack) return refreshThreads()
        }),
  )
  setUndoAction(undoAction)
  void settled.then((results) => {
    refreshCounts()
    const refused = groups.filter((_, i) => results[i].status === 'rejected')
    if (!refused.length || undone) return
    putBack?.(refused.flatMap(([, rows]) => rows))
    refreshThreads()
  })
  raisePerAccountToast(settled, done, undoAction)
}

const setThreadsSeen = (threads: Thread[], seen: boolean) => {
  if (seen)
    byAccount(threads).forEach(([account, rows]) =>
      closeThreadNotifications(
        router,
        account,
        rows.map((t) => t.thread_id),
      ),
    )
  const changed = threads.filter((t) => t.seen !== (seen ? 1 : 0))
  if (!changed.length) return
  const told = {
    done: __('Marked as {0}', [seen ? __('read') : __('unread')]),
    undone: __('Changes undone'),
  }
  if (actedLongly(changed, seen ? 'read' : 'unread', {}, told)) return
  const applySeen = (value: 0 | 1) => changed.forEach((t) => (t.seen = value))
  applySeen(seen ? 1 : 0)
  raiseOptimisticToast(
    perAccount(changed, (account, rows) => actIn(account, rows, seen ? 'read' : 'unread'))
      .then(refreshCounts)
      .catch((error) => {
        applySeen(seen ? 0 : 1)
        throw error
      }),
    { onClick: __('Conversations marked as {0}', [seen ? __('read') : __('unread')]) },
  )
}

const setThreadsFlagged = (threads: Thread[], flagged: boolean) => {
  const changed = threads.filter((t) => t.flagged !== (flagged ? 1 : 0))
  if (!changed.length) return
  const apply = (value: 0 | 1) => changed.forEach((t) => (t.flagged = value))
  apply(flagged ? 1 : 0)
  perAccount(changed, (account, rows) => actIn(account, rows, flagged ? 'star' : 'unstar')).catch(
    (error) => {
      apply(flagged ? 0 : 1)
      raiseError(error)
    },
  )
}

const setThreadsSpam = (threads: Thread[], spam: boolean) =>
  fileThreads(threads, spam ? 'junk' : 'not_junk', { screenAction: spam ? null : 'Accepted' })

const archiveThreads = (threads: Thread[]) => fileThreads(threads, 'archive')
const unarchiveThreads = (threads: Thread[]) => fileThreads(threads, 'unarchive')
const trashThreads = (threads: Thread[]) => fileThreads(threads, 'trash')

const takeSelected = () => {
  const rows = selectedRows.value
  resetSelections()
  return rows
}
const archiveSelected = () => archiveThreads(takeSelected())
const trashSelected = () => trashThreads(takeSelected())
const deleteSelected = () => confirmDelete(takeSelected())

const { pinThreads, pinMails } = useThreadPin()

const { clearReturned } = useClearReturned()
const clearAllReturned = () => clearReturned((threadRows.value ?? []).filter((row) => row.returned))

const selectActions = buildSelectActions(
  () => selectedRows.value,
  () => ({
    archive: folder === 'archive',
    trash: isTrashFolder.value,
    drafts: folder === 'drafts',
    pinnable: folder === INBOX_FOLDER,
    snoozable: canSnooze.value && folder !== SNOOZED_FOLDER,
    snoozed: folder === SNOOZED_FOLDER,
  }),
  {
    star: () => setThreadsFlagged(takeSelected(), true),
    unstar: () => setThreadsFlagged(takeSelected(), false),
    archive: archiveSelected,
    unarchive: () => unarchiveThreads(takeSelected()),
    junk: () => setThreadsSpam(takeSelected(), true),
    notJunk: () => setThreadsSpam(takeSelected(), false),
    trash: trashSelected,
    delete: deleteSelected,
    read: () => setThreadsSeen(takeSelected(), true),
    unread: () => setThreadsSeen(takeSelected(), false),
    pin: () => pinThreads(takeSelected(), true),
    unpin: () => pinThreads(takeSelected(), false),
    snooze: () => askSnooze(takeSelected()),
    snoozeMenu: (_, { slots }) =>
      h(
        SnoozeMenu,
        {
          current: snoozedUntilOf(selectedRows.value),
          onPick: (until: string) => snoozeTo(takeSelected(), until),
        },
        slots,
      ),
    snoozeOptions: () =>
      timeMenuOptions(
        snoozeChoices(),
        (until) => snoozeTo(takeSelected(), until),
        () => askSnooze(takeSelected(), true),
      ),
    unsnooze: () => unsnoozeThreads(takeSelected()),
  },
)

const showDelete = ref(false)
const toDelete = ref<Thread[]>([])

const confirmDelete = (rows: Thread[]) => {
  if (!rows.length) return
  if (folder === 'drafts') return discardDrafts(rows)
  toDelete.value = rows
  showDelete.value = true
}

const deleteOptions = computed(() =>
  deleteForeverOptions(toDelete.value.length, () => {
    showDelete.value = false
    handleDelete(toDelete.value)
  }),
)

const discardDrafts = (rows: Thread[]) => {
  const held = draftIdsOf(rows)
  const names = rows.flatMap((row) => row.draft_ids.map((id) => `${row.account}|${id}`))
  const keys = rows.map(threadKey)
  goToNextThreadOrClose(keys)
  closeComposeWindowFor(held)
  held.forEach(holdDraft)
  const dropCopies = rows.map((row) => setAsideDraftCopies(row.account ?? '', row.draft_ids))
  const show = () => held.forEach(releaseDraft)
  commitAfterUndo({
    message: rows.length === 1 ? __('Draft discarded') : __('Drafts discarded'),
    removal: { kind: 'messages', names },
    onSent: () => {
      dropCopies.forEach((drop) => drop())
      refreshCounts()
      refreshThreads()
    },
    restore: show,
    undoSlot: { set: (action) => setUndoAction(action), retire: retireUndoAction },
  })
}

const handleDelete = (rows: Thread[]) => {
  const deleted = rows.length === 1 ? __('Conversation deleted') : __('Conversations deleted')
  if (actedLongly(rows, 'delete', {}, { done: deleted })) return
  goToNextThreadOrClose(rows.map(threadKey))
  keptRead.release(rows.map(threadKey))
  closeComposeWindowFor(draftIdsOf(rows))
  raiseOptimisticToast(
    perAccount(rows, (account, own) => actIn(account, own, 'delete', { leaves: folder })).then(
      refreshCounts,
      (error) => {
        refreshThreads()
        throw error
      },
    ),
    { onClick: rows.length === 1 ? __('Conversation deleted') : __('Conversations deleted') },
  )
}

watch(
  () => folder,
  () => {
    reloadFilter()
    resetThreads()
  },
)

const unreadCount = computed(() => {
  const shown = store.unifiedFolders.data?.find((f: UnifiedFolder) => f.slug === folder)
  return shownUnread(shown?.role, shown?.unread_threads)
})

usePageTitle(() =>
  threadID
    ? ''
    : appDocumentTitle(
        `${unreadCount.value ? `(${unreadCount.value})` : ''} ${folderLabel.value}`,
        'Mail',
      ),
)

const reloadInterval = ref<ReturnType<typeof setInterval>>()
const onNewMail = () => refreshThreads()
const pollWithoutPush = () =>
  // SAFETY: the Mail layout provides its socket.io socket as `$socket` (see socket.ts).
  !(socket as { connected?: boolean } | undefined)?.connected && onNewMail()
onMounted(() => {
  reloadInterval.value = setInterval(pollWithoutPush, 30000)
  socket.on('new_mail_created', onNewMail)
  socket.on('mail_changed', onNewMail)
  window.addEventListener('keydown', handleKeyDown)
})
onUnmounted(() => {
  if (reloadInterval.value) clearInterval(reloadInterval.value)
  socket.off('new_mail_created', onNewMail)
  socket.off('mail_changed', onNewMail)
  window.removeEventListener('keydown', handleKeyDown)
})

const { cards: categoryCards, ready: categoryCardsReady } = useCategoryCards(
  () => folder === INBOX_FOLDER && 'unified',
  () => inboxTabs.value,
)
</script>

<style scoped></style>
