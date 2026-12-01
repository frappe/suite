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
              v-else-if="listState === 'empty'"
              class="text-ink-gray-5 flex flex-col items-center px-3 py-10 text-center text-p-sm sm:px-5"
            >
              <NoMails v-if="isMobile || !showReadingPane" class="text-ink-gray-2 mb-2 size-16" />
              <p>
                {{
                  filter
                    ? __('No mails found for the selected filter.')
                    : __('No mails in {0}.', [inboxCategory ? tabName(inboxCategory) : folderLabel])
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
                    :account-label="shortAccountLabel(row.threads[0].account_name)"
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
                    :account-label="shortAccountLabel(row.thread.account_name)"
                    :mail="row.thread"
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
              <LoaderCircle class="text-ink-gray-5 size-5 animate-spin sm:size-4" />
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
            :messages="pane.row?.messages"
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
      <p>{{ __('No mails in {0}.', [folderLabel]) }}</p>
      <Button
        class="mt-3"
        variant="ghost"
        :label="__('Refresh')"
        :disabled="isFetching"
        @click="refreshThreads()"
      >
        <template #prefix>
          <RefreshCw class="icon" />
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
import { LoaderCircle, RefreshCw } from 'lucide-vue-next'
import { computed, h, inject, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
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
import { byLatestMail, useCategoryCards } from '@/apps/mail/composables/useCategoryCards'
import { listScope } from '@/apps/mail/composables/useClearList'
import { useClearReturned } from '@/apps/mail/composables/useClearReturned'
import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'
import { tabName, useInboxTabs } from '@/apps/mail/composables/useInboxTabs'
import { useKeptRead } from '@/apps/mail/composables/useKeptRead'
import { useListRows, type NavRow } from '@/apps/mail/composables/useListRows'
import { useListSelection } from '@/apps/mail/composables/useListSelection'
import { useMailRemoval } from '@/apps/mail/composables/useMailRemoval'
import { PAGE_LENGTH, usePaginatedThreads } from '@/apps/mail/composables/usePaginatedThreads'
import { usePullToRefresh } from '@/apps/mail/composables/usePullToRefresh'
import { useRestoredRows } from '@/apps/mail/composables/useRestoredRows'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { useThreadPin } from '@/apps/mail/composables/useThreadPin'
import { useThreadSwipe } from '@/apps/mail/composables/useThreadSwipe'
import { userStore } from '@/apps/mail/stores/user'
import type { Mail, Mailbox, MailboxData, MailCopy, Thread, UnifiedFolder } from '@/apps/mail/types'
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
import { useListFilter } from '@/apps/mail/utils/listFilter'
import {
  hasCursor,
  isNavigationKey,
  navigationOffset,
  neighbourAfterRemoval,
  stepFromKey,
  useGPrefix,
} from '@/apps/mail/utils/listNavigation'
import { mailCopies, mailCopyIds, threadStarIds } from '@/apps/mail/utils/mailCopies'
import {
  archivable,
  holdsReceivedMail,
  isReceived,
  unarchivable,
} from '@/apps/mail/utils/receivedMail'
import { resnooze, type Waited } from '@/apps/mail/utils/resnooze'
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
  framed: () => !!inboxTab.value || !!filter.value || filterChanged.value,
})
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

const threads = useInfiniteQuery(api.mail.unified.threads, () => ({
  folder,
  limit: PAGE_LENGTH,
  start: 0,
  filter_by: filter.value,
  category: inboxCategory.value,
}))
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
const threadRows = computed(() =>
  restoredRows.withRestored(
    keptRead.withKept(
      threads.rows
        .map((row) => threadRow(row, store.accountId))
        .filter((row) => !isDiscardingDraft(row, { inDrafts: folder === 'drafts' }))
        .map(withoutHeldDrafts),
    ),
  ),
)
watch(threadRows, keptRead.keep)
const retryList = () => void refetchThreads()

const refreshCounts = () => void store.refreshCounts()

const shortAccountLabel = (name?: string | null) =>
  name ? (store.accountShortNames[name] ?? name) : undefined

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
  const messages = thread.messages?.length ? thread.messages : [thread]
  if (key === 'e') {
    e.preventDefault()
    if (archivable(messages, thread)) handleArchive(thread)
    else if (unarchivable(messages, thread)) handleUnarchive(thread)
    return true
  }

  if (key === '!') {
    e.preventDefault()
    if (isJunkFolder.value) handleSetSpamStatus(false, thread)
    else if (holdsReceivedMail(messages, thread.sent)) handleSetSpamStatus(true, thread)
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
      const messagesOf = (t: Thread) => (t.messages?.length ? t.messages : [t])
      if (rows.some((t) => archivable(messagesOf(t), t))) archiveSelected()
      else if (rows.some((t) => unarchivable(messagesOf(t), t))) unarchiveThreads(takeSelected())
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

const messageIds = (thread: Thread) => (thread.messages ?? []).map((m) => m.id)

type PaneCommand =
  | {
      kind: 'add'
      input: {
        ids: string[]
        mailbox_id: string
      }
    }
  | {
      kind: 'remove'
      input: {
        ids: string[]
        mailbox_id: string
      }
    }

function runPaneCommand(command: PaneCommand, account?: string) {
  const acting = account ?? openRow.value?.account
  if (!acting) return Promise.reject(new Error(__('Conversation is no longer in the list.')))
  const input = { ...command.input, account: acting }
  return command.kind === 'add'
    ? client.mutation(api.mail.messages.addToFolder, input, afterUndos)
    : client.mutation(api.mail.messages.removeFromFolder, input, afterUndos)
}
const messageIdsOf = (thread: Thread) => thread.messages?.flatMap(mailCopyIds) ?? [thread.id]

const handleSyncUnseen = (ids: string[]) => {
  const thread = openRow.value
  if (!thread) return
  let changed = false
  thread.messages?.forEach((message) => {
    if (ids.includes(message.id)) {
      message.seen = 0
      changed = true
    }
  })
  if (changed) thread.seen = 0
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
  const apply = (item: { mailboxes: Mailbox[] }) => {
    if (add) {
      if (!item.mailboxes.some((m) => m.mailbox_id === mailboxId))
        item.mailboxes.push({
          ...entry,
        })
    } else if (item.mailboxes.length > 1) {
      item.mailboxes = item.mailboxes.filter((m) => m.mailbox_id !== mailboxId)
    }
  }
  apply(thread)
  thread.messages?.forEach(apply)
  mailThread.value?.syncMailboxMembership(mailboxId, add)
}
const handleAddToMailbox = (mailboxId: string) => {
  const thread = openRow.value
  if (!thread) return
  const ids = (thread.messages ?? [])
    .flatMap(mailCopies)
    .filter(
      (m) =>
        !m.draft &&
        (![thread.inbox, thread.archive].includes(mailboxId) || isReceived(m, thread.sent)),
    )
    .map((m) => m.id)
  if (!ids.length) return
  const folder = folderName(mailboxId)
  const snapshot = threadSnapshot(thread)
  syncFolderTag(mailboxId, true)

  const forward = runPaneCommand(
    {
      kind: 'add',
      input: {
        ids,
        mailbox_id: mailboxId,
      },
    },
    thread.account,
  ).catch((error) => {
    syncFolderTag(mailboxId, false)
    throw error
  })
  const undoAction = afterLanding(forward, () => {
    syncFolderTag(mailboxId, false)
    raiseOptimisticToast(restoreMails(thread.account, snapshot), {
      onClick: folder
        ? __('Conversation removed from {0}', [folder])
        : __('Conversation removed from folder'),
    })
  })
  setUndoAction(undoAction)
  raiseOptimisticToast(
    forward,
    {
      onClick: folder
        ? __('Conversation added to {0}', [folder])
        : __('Conversation added to folder'),
    },
    undoAction,
  )
}
const handleRemoveFromMailbox = (mailboxId: string) => {
  const thread = openRow.value
  if (!thread) return
  const folder = folderName(mailboxId)
  const snapshot = threadSnapshot(thread)
  syncFolderTag(mailboxId, false)

  const forward = runPaneCommand(
    {
      kind: 'remove',
      input: {
        ids: messageIdsOf(thread),
        mailbox_id: mailboxId,
      },
    },
    thread.account,
  ).catch((error) => {
    syncFolderTag(mailboxId, true)
    throw error
  })
  const undoAction = afterLanding(forward, () => {
    syncFolderTag(mailboxId, true)
    raiseOptimisticToast(restoreMails(thread.account, snapshot), {
      onClick: __('Conversation added back'),
    })
  })
  setUndoAction(undoAction)
  raiseOptimisticToast(
    forward,
    {
      onClick: folder
        ? __('Conversation removed from {0}', [folder])
        : __('Conversation removed from folder'),
    },
    undoAction,
  )
}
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
  viewMailbox: (thread) => thread.view_mailbox,
  outgoing: () => isOutgoingFolder.value,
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

  if (!seen && openKey.value === threadKey(thread)) closeThread()
  const applySeen = (value: 0 | 1) => {
    thread.seen = value
    thread.messages?.forEach((m) => (m.seen = value))
  }
  applySeen(seen ? 1 : 0)
  const request = client
    .mutation(api.mail.messages.seen, {
      account: thread.account,
      ids: messageIds(thread),
      seen,
    })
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

const handleSetFlagged = (
  thread: Thread,
  flagged: boolean,
  ids: string[] = threadStarIds(thread, flagged),
) => {
  const rowChanged = ids.includes(thread.id)
  const applyRow = (value: 0 | 1) => {
    if (rowChanged) thread.flagged = value
  }
  const applyPane = (value: boolean) => {
    if (openKey.value === threadKey(thread)) mailThread.value?.syncFlagged(ids, value)
  }
  applyRow(flagged ? 1 : 0)
  applyPane(flagged)
  client
    .mutation(api.mail.messages.flag, {
      account: thread.account,
      ids,
      flagged,
    })
    .catch((error) => {
      applyRow(flagged ? 0 : 1)
      applyPane(!flagged)
      raiseError(error)
    })
}

const goToNextThreadOrClose = (moved: string | string[]) => {
  const movedKeys = new Set(Array.isArray(moved) ? moved : [moved])
  if (!openKey.value || !movedKeys.has(openKey.value)) return
  const keys = threadIDs.value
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
const threadSnapshot = (thread: Thread) => (thread.messages ?? []).map(mailSnapshot)
const restoreMails = (
  account: string,
  mails: ReturnType<typeof mailSnapshot>[],
  screenAction: string | null = null,
) =>
  client
    .mutation(api.mail.messages.setFolders, {
      account,
      mails,
      screen_action: screenAction,
    })
    .then(refreshCounts)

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
  { target, screenAction }: { target?: string; screenAction?: string | null } = {},
) => {
  if (!threads.length) return
  const leaves = leavesFolder(action, threads[0], target)
  const putBack = leaves ? leaveList(threads) : undefined
  if (action === 'trash' || action === 'junk') closeComposeWindowFor(copyIds(threads))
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
  const done: ToastTiming<unknown[]> =
    action === 'archive' && !leaves
      ? {
          onAnswer: (answers) =>
            answers.some((a) => !!a && typeof a === 'object' && 'left_inbox' in a && a.left_inbox)
              ? said()
              : __('Added to Archive'),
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
  actPerAccount(
    threads,
    (account, rows) =>
      client
        .mutation(
          api.mail.messages.file,
          {
            account,
            ids: copyIds(rows),
            action,
            mailbox: target ?? null,
            screen_action: screenAction ?? null,
            leaves: leaves ? folder : null,
          },
          afterUndos,
        )
        .then((filed) => {
          if (!leaves) refreshThreads()
          return filed
        }),
    done,
    leaves ? { onClick: undone } : { onAnswer: undone },
    {
      undoScreen:
        screenAction === 'Accepted' ? 'Spam' : screenAction === 'Spam' ? 'Accepted' : null,
      putBack,
    },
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
  const leaves = folder !== SNOOZED_FOLDER
  const putBack = leaves ? leaveList(threads) : undefined
  actPerAccount(
    threads,
    (account, rows) =>
      client.mutation(
        api.mail.messages.snooze,
        { account, ids: copyIds(rows), until, leaves: leaves ? folder : null },
        afterUndos,
      ),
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
  const putBack = leaveList(threads)
  const waited = new Map<string, Waited[]>()
  actPerAccount(
    threads,
    (account, rows) =>
      client
        .mutation(
          api.mail.messages.unsnooze,
          { account, ids: copyIds(rows), leaves: folder },
          afterUndos,
        )
        .then((answer) => waited.set(account, answer.waited)),
    {
      onClick: threads.length === 1 ? __('Conversation unsnoozed') : __('Conversations unsnoozed'),
    },
    {
      onClick:
        threads.length === 1 ? __('Conversation moved back') : __('Conversations moved back'),
    },
    { putBack, restore: (account) => resnooze(account, waited.get(account) ?? []) },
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

const copyIds = (threads: Thread[]) =>
  threads.flatMap((t) => t.messages?.flatMap(mailCopyIds) ?? [t.id])
const copySnapshot = (threads: Thread[]) =>
  threads.flatMap((t) => (t.messages ?? []).flatMap(mailCopies)).map(mailSnapshot)

const actPerAccount = (
  threads: Thread[],
  request: (account: string, rows: Thread[]) => Promise<unknown>,
  done: ToastTiming<unknown[]>,
  undoSuccess: ToastTiming,
  {
    undoScreen = null,
    putBack,
    restore,
  }: {
    undoScreen?: string | null
    putBack?: (rows: Thread[], inverted?: Promise<unknown>) => void
    restore?: (account: string) => Promise<unknown>
  } = {},
) => {
  const groups = byAccount(threads)
  const snapshots = groups.map(([account, rows]) => [account, copySnapshot(rows)] as const)
  const settled = Promise.allSettled(groups.map(([account, rows]) => request(account, rows)))
  const landed = settled.then((results) =>
    groups.filter((_, i) => results[i].status === 'fulfilled').map(([account]) => account),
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
        .then((accounts) =>
          Promise.all(
            snapshots
              .filter(([account]) => accounts.includes(account))
              .map(([account, mails]) =>
                restore ? restore(account) : restoreMails(account, mails, undoScreen),
              ),
          ),
        )
        .then(() => {
          if (!putBack) return refreshThreads()
        }),
  )
  setUndoAction(undoAction)
  void settled.then((results) => {
    refreshCounts()
    const refused = snapshots.filter((_, i) => results[i].status === 'rejected')
    refused.forEach(([account, mails]) => void restoreMails(account, mails).catch(() => {}))
    if (!refused.length || undone) return
    putBack?.(groups.filter((_, i) => results[i].status === 'rejected').flatMap(([, rows]) => rows))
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
  const applySeen = (value: 0 | 1) =>
    changed.forEach((t) => {
      t.seen = value
      t.messages?.forEach((m) => (m.seen = value))
    })
  applySeen(seen ? 1 : 0)
  raiseOptimisticToast(
    perAccount(changed, (account, rows) =>
      client.mutation(api.mail.messages.seen, { account, ids: copyIds(rows), seen }),
    )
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
  perAccount(changed, (account, rows) =>
    client.mutation(api.mail.messages.flag, {
      account,
      ids: rows.flatMap((row) => threadStarIds(row, flagged)),
      flagged,
    }),
  ).catch((error) => {
    apply(flagged ? 0 : 1)
    raiseError(error)
  })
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

const copiesHere = (rows: Thread[]) =>
  rows.flatMap((thread) =>
    (thread.messages ?? [])
      .flatMap(mailCopies)
      .filter((copy) => copy.mailboxes.some((m) => m.mailbox_id === thread.view_mailbox))
      .map((copy) => copy.name),
  )

const discardDrafts = (rows: Thread[]) => {
  const names = copiesHere(rows)
  const keys = rows.map(threadKey)
  goToNextThreadOrClose(keys)
  closeComposeWindowFor(rows.flatMap(messageIds))
  const held = rows.flatMap((row) => row.messages.filter((m) => m.draft).map((m) => m.id))
  held.forEach(holdDraft)
  const show = () => held.forEach(releaseDraft)
  commitAfterUndo({
    message: rows.length === 1 ? __('Draft discarded') : __('Drafts discarded'),
    removal: { kind: 'messages', names },
    onSent: () => {
      refreshCounts()
      refreshThreads()
    },
    restore: show,
    undoSlot: { set: (action) => setUndoAction(action), retire: retireUndoAction },
  })
}

const handleDelete = (rows: Thread[]) => {
  const names = copiesHere(rows)
  goToNextThreadOrClose(rows.map(threadKey))
  keptRead.release(rows.map(threadKey))
  closeComposeWindowFor(rows.flatMap(messageIds))
  raiseOptimisticToast(
    client.mutation(api.mail.messages.delete, { names }).then(refreshCounts, (error) => {
      refreshThreads()
      throw error
    }),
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

const unreadCount = computed(
  () =>
    store.unifiedFolders.data?.find((f: UnifiedFolder) => f.slug === folder)?.unread_threads ?? 0,
)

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
onMounted(() => {
  reloadInterval.value = setInterval(onNewMail, 30000)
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
