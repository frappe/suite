<template>
  <!-- Mobile title header. The toolbar below carries the bottom border, matching the
	     mailbox structure. -->
  <!-- In a category other than Primary the title names it and leads back to Primary. -->
  <!-- A merged folder is named as one account's is: Inbox, Sent. -->
  <MobileTitleHeader
    v-if="isMobile"
    :with-back="!!inboxTab && inboxTab !== 'primary'"
    :with-menu="!inboxTab || inboxTab === 'primary'"
    :title="inboxTab && inboxTab !== 'primary' ? tabName(inboxTab) : folderLabel"
    @back="router.push(routeForTab('primary'))"
  >
    <!-- Actions on the list as a whole, such as clearing an Inbox tab. -->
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
  </MobileTitleHeader>

  <!-- Header -->
  <!-- hidden on mobile: the title row carries the folder name, and the header's
	     actions are the compose button and the sidebar sheet. Hidden (not v-if) so HeaderActions'
	     modals stay mounted for the views' v-model bindings. -->
  <!-- Stretched, the padding inside, so a split Inbox's tabs can run the header's full height and
       underline on its border — as the mailbox list's header is. -->
  <PageHeader class="hidden sm:flex">
    <!-- h-12: one height with or without the Inbox's tabs. The title's crumb stands a little taller
         than the tabs and the actions, and the bar grew with it. -->
    <div class="flex h-12 min-w-0 flex-1 items-center space-x-2 py-2.5">
      <!-- -ml-0.5 cancels the crumb's own padding so the title sits on the px-5 axis -->
      <Breadcrumbs
        v-if="!inboxTab"
        :items="[{ label: folderLabel, route: unifiedFolderRoute(folder) }]"
        class="-ml-0.5"
      />
      <!-- A split Inbox's tabs stand in for its title. -->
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
    <!-- The list in its frame, which is up while the list loads too. It shows its own empty and
         refused states (see usePaginatedThreads); without the frame, those fill the view below. -->
    <template v-if="listFramed">
      <ThreadPane
        :thread-open="!!threadID"
        @touch-start="onThreadTouchStart"
        @touch-move="onThreadTouchMove"
        @touch-end="onThreadTouchEnd"
        @touch-cancel="onThreadTouchCancel"
      >
        <template #list>
          <!-- On a phone these scroll with the list, at its top. -->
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
              <!-- The filters as chips, where the selector would go. -->
              <!-- On a phone the chips stay while selecting: the selection bar floats at the bottom
                 (MobileSelectionBar), so the list below doesn't move. -->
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

          <!-- The gap a pull to refresh opens above the list. -->
          <PullToRefreshIndicator
            v-if="isMobile"
            :offset="pull.offset"
            :progress="pull.progress"
            :pulling="pull.pulling"
            :refreshing="pull.refreshing"
          />
          <!-- Mail list -->
          <div
            ref="mailList"
            class="h-full overflow-y-auto overscroll-contain max-sm:pb-[calc(9rem+env(safe-area-inset-bottom))]"
            :style="pull.listStyle"
            @focusin="onListFocusIn"
          >
            <div ref="listTop" />
            <!-- An empty tab keeps its tabs, and an empty filtered list its filter, to leave it by.
                 While the list loads, its rows stand here in outline. -->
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
              <!-- Not in Split View, whose reading pane beside the list already shows it. -->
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
                <!-- Mobile: group select ("all of Today") appears only in selection mode. -->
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
                <!-- A stack row stands in for a run of look-alike threads; when expanded, its
								     members follow it as ordinary (indented) rows — the same model as the
								     mailbox list. -->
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
            <!-- Infinite-scroll sentinel: entering the viewport near the list bottom loads the next
						     batch (appended, never refetching loaded rows). Sits after all groups. -->
            <div ref="loadMoreSentinel" class="h-px" />
            <!-- On a phone, the pull to refresh spinner's size and band (PullToRefreshIndicator). -->
            <div v-if="loadingMore" class="flex justify-center py-4 sm:py-3">
              <LoaderCircle class="text-ink-gray-5 size-5 animate-spin sm:size-4" />
            </div>
          </div>
        </template>

        <!-- Rendered with no thread open too so its own "Select an email" placeholder
				     fills the pane, as in MailboxView. A deep link whose row isn't in the
				     loaded window stays gated: the pane's action handlers act on the row.
				     The owning account scopes the pane (folder menus, reply identities) —
				     opening a cross-account thread does NOT switch the active account.
				     set-seen passes `seen` as `silent` too: the pane only marks read silently
				     (on open), while its explicit action is Mark as Unread — as in MailboxView. -->
        <!-- On a phone, the threads either side of the open one too, ready for a swipe (see
             ThreadSlot). Only the open one acts, so its handlers are the open row's. -->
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
        <!-- The open thread's row is on its way with the list: the pane stands in outline until
             it lands, not a blank half. Its toolbar is the thread's own, which outlines its buttons
             while it has no thread. -->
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

    <!-- No mails -->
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
import MobileTitleHeader from '@/apps/mail/components/mobile/MobileTitleHeader.vue'
import PhoneListHead from '@/apps/mail/components/mobile/PhoneListHead.vue'
import PullToRefreshIndicator from '@/apps/mail/components/PullToRefreshIndicator.vue'
import SnoozeMenu from '@/apps/mail/components/SnoozeMenu.vue'
import StackListItem from '@/apps/mail/components/StackListItem.vue'
import ThreadHeader from '@/apps/mail/components/ThreadHeader.vue'
import ThreadPane from '@/apps/mail/components/ThreadPane.vue'
import { hidePhoneBarsOnScroll } from '@/apps/mail/composables/phoneBarsAway'
import { byLatestMail, useCategoryCards } from '@/apps/mail/composables/useCategoryCards'
import { listScope } from '@/apps/mail/composables/useClearList'
import { useClearReturned } from '@/apps/mail/composables/useClearReturned'
import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'
import { useConversationPrefetch } from '@/apps/mail/composables/useConversationPrefetch'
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
  afterUndoing,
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
import { translate as __ } from '@/platform/translation'

const { isMobile } = useScreenSize()
const { listReloadRequest, rowReloadRequest } = useListReload()
const showReadingPane = useReadingPane()

// Mail from a sender nobody has decided on yet is marked in the list, as in a single account's.
const screener = useScreener()

// The `mail-unified-mail` route carries the open thread's owning accountId and mailbox. The
// mailbox falls through as a plain attribute — every row carries its own folder ids, which is what
// the pane and its actions target — and this component (a fragment) cannot inherit attributes, so it
// inherits nothing. accountId is read: it is half of the open thread's identity here (see openKey).
defineOptions({
  inheritAttrs: false,
})
const { folder, accountId, threadID } = defineProps<{
  // The folder's slug, the same in every account (see utils/unifiedFolders).
  folder: string
  accountId?: string
  threadID?: string
}>()
const route = useRoute()
const router = useRouter()
const socket = inject('$socket')
const store = userStore()

const folderLabel = computed(() => unifiedFolderLabel(folder, store.unifiedFolders.data))

// Read off the slug rather than any one account's mailbox ids, which differ from row to row.
const isTrashFolder = computed(() => folder === 'trash')
const isJunkFolder = computed(() => folder === 'junk')

// Sent and Drafts are about who the mail is going to, so their rows name the recipients.
const isOutgoingFolder = computed(() => folder === 'sent' || folder === 'drafts')

// ── Infinite scroll ─────────────────────────────────────────────────────────────────────────────
// The loaded list (threadRows.value) is the single source of truth; usePaginatedThreads owns everything
// around it — the epochs, the refresh merge, the sentinel, the edge crossing. Rows are keyed by
// account + thread_id since the same thread_id can recur across accounts in this merged view.
const threadKey = (thread: Thread) => `${thread.account}:${thread.thread_id}`
// The threads a row of the list stands for, by key: a stack's run, a day header's day.
const rowKeys = (row: NavRow): string[] =>
  row.type === 'thread'
    ? [threadKey(row.thread)]
    : row.type === 'stack'
      ? row.threads.map(threadKey)
      : (getGroupThreads(row.dateKey) ?? [])

/**
 * The open thread's key, from the two route params that name it.
 *
 * A thread id is only unique within its account — they are short per-account counters, so two
 * inboxes of similar size hold the same ones — and this list spans accounts. Everything that
 * resolves or steps through threads works in key space for that reason: the row the pane is
 * showing, the cursor, the prev/next step, and the row a verdict moves on from.
 */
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
  // A step off the loaded edge opens the appended thread when the pane is showing, and otherwise
  // just takes the cursor to it — onto whatever row stands for it (see rowForThread).
  onEdgeThread: (key, action) => (action === 'open' ? openThread(key) : focusOnThread(key)),
  threadKey,
  // Deferred read — visibleThreadCount is declared below, with the rows it counts.
  fillProgress: () => visibleThreadCount.value,
  // Deferred reads too, as in the mailbox list.
  framed: () => !!inboxTab.value || !!filter.value || filterChanged.value,
  refreshesFirst: () => true,
})
// The phone's floating bars step aside while the list scrolls down.
hidePhoneBarsOnScroll(mailListRef)
// Where the category cards and the filter chips move into on a phone (see PhoneListHead).
const listTop = ref<HTMLElement | null>(null)

// The list's filters, their menu, and its title (see useListFilter) — all shared with the mailbox
// list.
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
  // The merged Inbox, when any of the accounts screens new senders.
  screenable: () =>
    folder === INBOX_FOLDER && !!store.userResource.data?.accounts?.some((a) => a.enable_screening),
  drafts: () => folder === 'drafts',
})

// The Inbox's category tabs, across every account; `inboxTab` is the open one, and undefined in any
// other folder or when the Inbox isn't split. `inboxCategory` is what the list asks for: none in All
// mail, the whole Inbox.
const {
  tabs: inboxTabs,
  active: inboxTab,
  category: inboxCategory,
  routeFor: routeForTab,
} = useInboxTabs(
  () => folder === INBOX_FOLDER && 'unified',
  () => unifiedFolderRoute(folder),
  // Another category is another list: it opens unfiltered, as another folder does.
  () => {
    reloadFilter()
    resetThreads()
  },
)
// What the list's menu clears (see listScope). Not offered where there is no folder to clear
// (Starred), nothing unread to clear (Sent, Drafts), or nothing worth reading (Trash and Junk, on
// their way out).
const clearScope = computed(() =>
  folder === STARRED_FOLDER || isOutgoingFolder.value || isTrashFolder.value || isJunkFolder.value
    ? undefined
    : listScope(inboxCategory.value, folderLabel.value, filter.value),
)

// The engine owns loaded windows and refreshes their rows together.
const threads = useInfiniteQuery(api.mail.unified.threads, () => ({
  folder,
  limit: PAGE_LENGTH,
  filter_by: filter.value,
  category: inboxCategory.value,
}))
// Drafts discarded but still inside their Undo window are off the list, not yet off the server.
// Held by message id, so only a row made of those drafts goes: the conversation a reply draft
// belongs to keeps its row in every other folder.
const {
  isDiscarding: isDiscardingDraft,
  withoutHeldDrafts,
  holdDraft,
  releaseDraft,
} = useDiscardingDrafts()
// Filtered to unread mail, what is read here stays until the list changes (see useKeptRead).
const keptRead = useKeptRead({
  filtering: () => !!filter.value?.split(',').includes('unread'),
  scope: () => [folder, filter.value, inboxTab.value],
  key: threadKey,
})
// Put back by an Undo before its inverse is sent, the server listing them again only after it.
const restoredRows = useRestoredRows({
  key: threadKey,
  scope: () => [folder, filter.value, inboxTab.value],
  reread: () => refreshList(),
})
// Each row the list read gives is built once (P9): the loaded pages are materialized once per change,
// so a row unchanged since keeps its object, and nothing is built again for it.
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
        .filter((row) => !isDiscardingDraft(row, { inDrafts: folder === 'drafts' }))
        .map(withoutHeldDrafts),
    ),
  ),
)
watch(threadRows, keptRead.keep)
// Ask again for a list that failed to load, settling its drafts like any other read.
const retryList = () => void refetchThreads()

// After an action, and on the poll: every count the sidebar shows, the merged folders' included.
const refreshCounts = () => void store.refreshCounts()

// The row's account, by its short name: blank for the currently open account (only
// the odd ones out get labelled), the local part otherwise, unless two accounts share one.
const shortAccountLabel = (name?: string | null) =>
  name ? (store.accountShortNames[name] ?? name) : undefined

// Filters and folder changes reset engine paging; reset the corresponding presentation state too.
const resetThreads = () => {
  // A reset replaces the list with a fresh first window, so any prior collapse or stack expansion no
  // longer maps to what's shown — clear them (else a group collapsed under one filter stays collapsed
  // and hides its threads).
  collapsedGroups.value = []
  expandedStacks.value = new Set()
  // Ticked threads belong to the list they were ticked in; another folder or filter starts clear.
  resetSelections()
  void refetchThreads()
  refreshCounts()
}

// Refresh the loaded windows without changing the reader's selection.
const refreshThreads = (reloadCounts = true) =>
  Promise.all([refreshList(), reloadCounts && store.refreshCounts()])

// A verdict on a sender, from the pane or anywhere else, changes which rows are waiting: the
// "Unknown sender" filter drops the ones decided.
watch(useScreener().version, () => refreshThreads(false))

// The layout's composer, announcing that it sent something (see useListReload). A refresh rather
// than a reset, so the reader keeps their place in a list that spans every account.
watch(listReloadRequest, () => refreshThreads())
// A reply saved in a conversation the reader has left, when its row is here.
watch(rowReloadRequest, (request) => {
  if (threadRows.value.some((row) => row.thread_id === request?.threadId)) refreshThreads()
})

// The pane asked for a reload (a reply was sent, a message deleted, …). The list refresh keeps
// already-loaded rows to hold the reader's place (see usePaginatedThreads), so it never updates the
// open row — refetch the thread directly, scoped to its owning account, and write it onto the row so
// the pane re-derives from fresh messages. MailboxView resets its whole list instead; doing that here
// would blank the pane for any row outside the first window (the pane only renders loaded rows).
const reloadPaneThread = () => refreshThreads()

// The rendered rows and the keyboard cursor: date groups, stacks, and the marker that walks them —
// all shared with the mailbox list (see useListRows). Chatty senders stack here exactly as they do
// there: buildListRows keys runs by account + day + sender, so a run never mixes accounts even in
// this merged list. And not in the same folders: every row in Sent or Drafts is from the reader, and
// Starred is curated by hand (see MailboxView's stackingEnabled).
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
  // Account-qualified, both of them: the cursor can be pointed straight at a thread, and it lands
  // on the right account's row when two of them share a thread id.
  rowKey: threadKey,
  threadKey,
  stackingEnabled: () => !isOutgoingFolder.value && folder !== STARRED_FOLDER,
  pinsLead: () => folder === INBOX_FOLDER,
  hasMore: () => canGoNext.value,
  openThreadID: () => openKey.value,
  onOpenThreadHidden: () => closeThread(),
  container: mailListRef,
})
// Conversations read ahead of a click, so opening them is instant (see useConversationPrefetch).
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

// The ticked threads and the phone's selection mode, as in a single account's list (see
// useListSelection). Ticked threads are named by key, since thread ids repeat across accounts.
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

// A pull down from the top of the list, on a phone, refreshes it (see usePullToRefresh). Not while
// rows are ticked, where the toolbar's refresh steps aside too.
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

// ThreadHeader's prev/next arrows compare their list against the route's plain thread id, so they
// get plain ids. Key space is for stepping and resolution — where landing on the wrong account's
// duplicate actually shows the wrong mail; here it would only mis-grey an arrow.
const headerThreadIDs = computed(() => (threadRows.value ?? []).map((t: Thread) => t.thread_id))

// The loaded row the open thread belongs to. Every mutation reads its account/archive/trash
// off the row, so the pane acts on the owning account without consulting the active one.
const rowByKey = (key?: string) =>
  key ? (threadRows.value ?? []).find((t: Thread) => threadKey(t) === key) : undefined
const openRow = computed(() => rowByKey(openKey.value))

// Swipe on the open thread (mobile): left → next thread, right → previous.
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
  // At the last loaded thread, stepping further loads the next window and opens what arrives.
  loadMoreThenOpenEdge(offset, 'open')
}

// Up/down/j/k walk the list, or the open thread when one is showing.
const gPrefix = useGPrefix()

// Thread shortcuts, acting on the open thread or — with none open — the row under the cursor.
// Each one goes through the row handlers, which read the account and its folder ids off the row
// itself, so a shortcut in the merged list targets the owning account like a click does.
// Returns true when it consumed the key.
const actionTarget = computed(() => {
  const key = openKey.value ?? focusedRowKey.value
  return (threadRows.value ?? []).find((t: Thread) => threadKey(t) === key)
})
const handleThreadActions = (e: KeyboardEvent, key: string) => {
  // Ticked threads take the shortcut first, as in a single account's list.
  if (selections.value.length) return handleSelectionShortcut(e, key)
  const thread = actionTarget.value
  if (!thread) return false

  // Backspace on Mac, Delete elsewhere.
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
  // Archive and Unarchive share a place, so E does whichever it shows, and nothing where neither
  // has anything to do.
  const messages = thread.messages?.length ? thread.messages : [thread]
  if (key === 'e') {
    e.preventDefault()
    if (archivable(messages, thread)) handleArchive(thread)
    else if (unarchivable(messages, thread)) handleUnarchive(thread)
    return true
  }

  // Junk takes only mail you received; Not junk, in Junk, whatever is there.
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
    // As on one thread: whichever of Archive and Unarchive the toolbar shows.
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
  // Chrome fires a keydown with no key when it autofills a field.
  if (!e.key) return
  const key = e.key.toLowerCase()
  if ((e.metaKey || e.ctrlKey) && key === 'a' && !shouldIgnoreKeypress(e, true)) {
    e.preventDefault()
    gPrefix.disarm()
    return toggleSelectAll(true)
  }
  if (shouldIgnoreKeypress(e)) return

  // Escape clears the selection, then backs out of the open thread, leaving the cursor's bar on its
  // row (see showCursor), then lets go of the cursor, as in a single account's list.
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

  // `g g` to the top, `G` to the bottom of what is loaded.
  if (key === 'g') {
    e.preventDefault()
    const intent = gPrefix.press(e.shiftKey)
    if (intent === 'first') return goToEdge(0)
    if (intent === 'last') return goToEdge(-1)
    return
  }
  // A letter after `g` is a mailbox jump, which MailLayout owns. Swallow it so `g j` doesn't
  // also step the cursor — `j` is the one key in both that map and the navigation keys.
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

  // With no thread open the keys move the cursor without opening anything, as the mailbox list
  // does — Enter opens what the marker is on, or folds the day. Shift ticks the run from where it
  // began, as there (see moveCursor).
  const rows = navigableRows.value
  const next = stepFromKey(rows, focusedRowKey.value, offset)
  if (next) {
    focusRow(next)
    moveCursor(from, rowKeys(next), e.shiftKey)
    return
  }
  // Off the bottom of what is loaded: load the next window and take the cursor into it. Only from a
  // row the cursor is actually on — a lost cursor restarts from the top instead (see stepFromKey).
  if (hasCursor(rows, focusedRowKey.value)) loadMoreThenOpenEdge(offset, 'focus')
}

// Enter opens a thread, toggles the stack, or folds the day the marker is sitting on.
const activateFocusedRow = () => {
  const row = focusedRow.value
  if (!row) return
  if (row.type === 'thread') return openThread(threadKey(row.thread))
  if (row.type === 'stack') return toggleStack(row)
  if (!isLastGroup(row.dateKey)) toggleGroupCollapse(row.dateKey)
}

// The open thread keeps its row in view, as the mailbox list does: stepping prev/next or deep-linking
// scrolls the merged list along, and the cursor follows so keyboard navigation resumes from it.
watch(openKey, (key) => key && revealThread(key), {
  immediate: true,
})

// `at()` so -1 reads as the last loaded thread. With a thread open the jump opens the edge one;
// otherwise it just moves the cursor there, mirroring the mailbox list.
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
    // The row's own ids, which is what the key was made of — and what the pane, its actions and
    // the URL all need in their plain form.
    params: { folder, accountId: row.account, threadID: row.thread_id },
    query: route.query,
  })
}

// Archive and Trash already have optimistic list removal; anything else is a plain move.
const moveOpenThread = (mailboxId: string) => {
  const row = openRow.value
  if (row) fileThreads([row], 'move', { target: mailboxId })
}

// Keep infinite scroll alive while the rendered list is too short to scroll (see topUpIfShort). Must
// stay below groupedRows: `watch` reads its source at setup.
watch(groupedRows, topUpIfShort)

// Per-item actions — each row carries its own account + that account's mailbox ids, so actions target
// the correct JMAP account without touching the active-account state.
const messageIds = (thread: Thread) => (thread.messages ?? []).map((m) => m.id)

// Each invocation passes its row's account through the shared mutation queue.
// The pane's remaining actions. Each names the row's own account rather than the active one — the
// thread route carries accountId so the router has already switched, but passing it explicitly keeps
// these correct if that ever stops being true. Mailbox ids come from the store, which is the row's
// account for the same reason.
// `account` must be captured by the caller BEFORE its optimistic update, not resolved here: the
// removals take the row out of the list first, and openRow is derived from that list — so by the
// time the request fires the row it names is already gone. Falling back to openRow only covers the
// actions that leave the row in place.
//
// A deep-linked thread outside the loaded window has no account to act within either; refuse rather
// than firing `account: undefined` at the server and having it fail silently.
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
  // Behind any Undo's inverse still to be sent (see afterUndoing).
  const input = { ...command.input, account: acting }
  return afterUndoing(() =>
    command.kind === 'add'
      ? client.mutation(api.mail.messages.addToFolder, input)
      : client.mutation(api.mail.messages.removeFromFolder, input),
  )
}
const messageIdsOf = (thread: Thread) => thread.messages?.flatMap(mailCopyIds) ?? [thread.id]

// Marked unread from a message downwards: MailThread reports the ids, we mirror it in the list.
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

// Folder membership shows as tags on the row and in the pane. Neither refetches, so both have to be
// told — mirroring syncListMailboxMembership plus MailThread's own syncMailboxMembership.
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
  // Not a draft, ever; and your own mail never into the Inbox or Archive (see filing.py).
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
  // Undo replays the exact membership rather than the inverse call: a mail that was already in
  // the folder before an "add" must stay in it afterwards.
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
  // Undo replays the exact membership rather than the inverse call.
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
  // Not junk accepts the sender, in the same request, as a single account's list does.
  if (thread)
    fileThreads([thread], spam ? 'junk' : 'not_junk', { screenAction: spam ? null : 'Accepted' })
}

// Per-message actions from a message's own menu, on the shared orchestration (see useMailRemoval).
// Each row carries the mailbox it was listed from, which is what it is summarised and dated by.
const { setUndoAction, retireUndoAction } = useUndo()
const { runMailRemoval } = useMailRemoval({
  row: () => openRow.value,
  mailThreadRef: mailThread,
  onEmptied: () => closeThread(),
  // Its last message gone, a conversation kept read on the list goes too; a failure keeps it again.
  removeRow: (_mail, thread) => {
    if (thread) keptRead.release([threadKey(thread)])
    // Put back only on the list it left: another filter or folder since has rules of its own.
    const at = keptRead.current()
    return () => {
      if (thread) keptRead.restore([thread], at)
      refreshThreads()
    }
  },
  viewMailbox: (thread) => thread.view_mailbox,
  outgoing: () => isOutgoingFolder.value,
})

// The pane's folder menus are scoped to the thread's own account, so its ids have to be resolved
// there too — the active account's list won't contain them for a thread from another account, and
// the lookup silently failing meant no folder tag appeared until a reload.
const paneScope = useAccountScope(() => openRow.value?.account)
const folderName = (mailboxId: string) =>
  paneScope.mailboxes.value.data?.find((m: MailboxData) => m.id === mailboxId)?._name
const undoMail = (mail: Mail, account: string | undefined, undoSuccess: string) => {
  // Every copy, as filing moved them all (see fileMail).
  const snapshots = mailCopies(mail).map(mailSnapshot)
  return {
    undoReq: () => restoreMails(account!, snapshots),
    undoSuccess,
  }
}
// One message and its copies, by the same rules as a conversation (see fileThreads).
// Behind any Undo's inverse still to be sent (see afterUndoing).
const fileMail = (mail: Mail, account: string | undefined, action: Filing, target?: string) => {
  if (!account) return Promise.reject(new Error(__('Conversation is no longer in the list.')))
  const input = {
    account,
    ids: mailCopyIds(mail),
    action,
    mailbox: target ?? null,
    screen_action: action === 'not_junk' ? ('Accepted' as const) : null,
  }
  return afterUndoing(() => client.mutation(api.mail.messages.file, input))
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
    // Undo flips the junk status back — name the resulting state, like the forward toast does.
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
  if (thread.seen === (seen ? 1 : 0)) return

  // Marking the open thread unread means "come back to this later", so leave the pane — staying
  // in it would just mark it read again. Same exit as useThreadActions does for the mailbox list.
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
      applySeen(seen ? 0 : 1) // revert the optimistic update
      throw error
    })
  // The auto mark-as-read on opening a thread is silent (no toast); still roll back on failure.
  if (silent) return void request.catch(() => {})
  raiseOptimisticToast(request, {
    onClick: __('Conversation marked as {0}', [seen ? __('read') : __('unread')]),
  })
}

// Star/unstar, from a list row (which names no mails, so its own representative one) or from the
// pane (which names the mails whose star was clicked — the whole thread from the header, one message
// from its own star). The row's `flagged` drives the list star while the pane's stars read each
// message, so BOTH have to be told: the pane's star stayed hollow when starring from the list, and
// the list's star stayed hollow when starring from the pane. Only the ids actually sent to the
// server are flipped locally, or a refetch would contradict whatever we lit up.
const handleSetFlagged = (
  thread: Thread,
  flagged: boolean,
  ids: string[] = threadStarIds(thread, flagged),
) => {
  // The row stands for its representative mail (see serialize_thread), so it takes the star only
  // when that mail is one of the ones being starred.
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
      // revert the optimistic update
      applyRow(flagged ? 0 : 1)
      applyPane(!flagged)
      raiseError(error)
    })
}

// The row is already dropped optimistically by the caller, so move on the server directly. On success just
// refresh counts (the row and its server row are both gone, so the append offset stays aligned and scroll is
// preserved). On failure, restore the row in place via the passed closure; rethrow so the toast reports the error.
// Acting on the open thread from the pane should leave you on the next one, not on a thread that
// is no longer in the list. Resolved before the row is removed, so the index is still meaningful;
// falls back to closing the pane at the end of the list. Mirrors MailboxView.
const goToNextThreadOrClose = (moved: string | string[]) => {
  const movedKeys = new Set(Array.isArray(moved) ? moved : [moved])
  if (!openKey.value || !movedKeys.has(openKey.value)) return
  const keys = threadIDs.value
  // Below first, then above — the same turn-around the mailbox makes at the end of the list.
  const next = neighbourAfterRemoval(
    keys,
    keys.indexOf(openKey.value),
    (key) => !movedKeys.has(key),
  )
  if (next) openThread(next)
  else closeThread()
}

// Undo restores each mail's exact mailbox set and junk flag rather than guessing an inverse: a
// thread that sat in two folders has to come back to both, and un-junking is not the same as moving.
const mailSnapshot = (mail: MailCopy) => ({
  id: mail.id,
  mailbox_ids: mail.mailboxes.map((m) => m.mailbox_id),
  junk: mail.junk,
})
const threadSnapshot = (thread: Thread) => (thread.messages ?? []).map(mailSnapshot)
// `screenAction` takes back the sender verdict the action gave (Not junk's Accepted), with the mail.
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

// Archive, Unarchive, Move, Junk, Not junk and Trash, on one thread or several, by the filing rules
// (suite/mail/filing.py), as in a single account's list: mail you received goes where it is filed,
// your sent mail never leaves Sent but by Trash, a draft is never filed. One request per account,
// carrying every copy of every message; one Undo puts back exactly what each account's request moved.
type Filing = 'archive' | 'unarchive' | 'move' | 'junk' | 'not_junk' | 'trash'
// Whether the conversation leaves this folder's list. Sent and Starred keep it whatever is filed:
// your sent mail stays, and so may the star.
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
  // The next thread is found on the list as it stands, the conversations still on it. Rows read in
  // the Unread filter go back on that list on Undo, or if the action fails (see useKeptRead).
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
  // Said on the click, but for an archive from a list the rows stay on: only the answer says whether
  // it left the Inbox or was only added to Archive.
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
        .mutation(api.mail.messages.file, {
          account,
          ids: copyIds(rows),
          action,
          mailbox: target ?? null,
          screen_action: screenAction ?? null,
          leaves: leaves ? folder : null,
        })
        .then((filed) => {
          // A list that keeps the rows reads them again for their new folders.
          if (!leaves) refreshThreads()
          return filed
        }),
    done,
    // Rows that left come back on the Undo's click; a list that kept them reads them again.
    leaves ? { onClick: undone } : { onAnswer: undone },
    {
      // Not junk accepted the senders; Undo puts them back as junk senders, as it puts the mail
      // back in Junk.
      undoScreen:
        screenAction === 'Accepted' ? 'Spam' : screenAction === 'Spam' ? 'Accepted' : null,
      putBack,
    },
  )
}
// Snoozing, per account as filing is. Asked of what is already snoozed it only changes the time, and
// the row stays. Undo, or a refusal, puts the mail back as filing's do; its row at the server then
// comes due with nothing to return, and goes.
const SNOOZED_FOLDER = 'snoozed'
const canSnooze = computed(() => [INBOX_FOLDER, 'archive', SNOOZED_FOLDER].includes(folder))
// Each button asks for the time in a menu of its own, and the folded More menu in a submenu; a
// phone's selection bar has none to hang one off, so it asks in the list's sheet, as a time of the
// reader's own is asked in its dialog, and what they asked about is held here meanwhile.
const showSnooze = ref(false)
const pickingSnooze = ref(false)
const snoozing = ref<Thread[]>([])
const snoozedUntilOf = (threads: Thread[]) =>
  (threads.length === 1 && threads[0].snoozed_until) || undefined
// `own`: straight to a time of the reader's own, the choices already passed over.
const askSnooze = (threads: Thread[], own = false) => {
  snoozing.value = threads
  if (own) pickingSnooze.value = true
  else showSnooze.value = true
}
// Takes the rows off the list, the open one's pane going on to the next, and returns how to put them
// back: held until the Undo's inverse lands, where one is given, and read in the Unread filter.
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
      client.mutation(api.mail.messages.snooze, {
        account,
        ids: copyIds(rows),
        until,
        leaves: leaves ? folder : null,
      }),
    { onClick: snoozedMessage(threads.length, until) },
    // Rows that left come back on the Undo's click; a list that kept them reads them again.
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
        .mutation(api.mail.messages.unsnooze, { account, ids: copyIds(rows), leaves: folder })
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

// Actions on several threads at once: a stack's run, or the ticked threads. They can span accounts,
// so each runs once per account, with that account's own folder ids, and one Undo puts every
// account's mail back as it was.
const byAccount = (threads: Thread[]) => {
  const groups = new Map<string, Thread[]>()
  threads.forEach((t) => groups.set(t.account, [...(groups.get(t.account) ?? []), t]))
  return [...groups.entries()]
}
const perAccount = (
  threads: Thread[],
  request: (account: string, rows: Thread[]) => Promise<unknown>,
) => Promise.all(byAccount(threads).map(([account, rows]) => request(account, rows)))

// The ids an action on several threads carries, and the state its Undo puts back: every copy of every
// message (see mailCopies), so a twin in Sent goes and comes back with the rest.
const copyIds = (threads: Thread[]) =>
  threads.flatMap((t) => t.messages?.flatMap(mailCopyIds) ?? [t.id])
const copySnapshot = (threads: Thread[]) =>
  threads.flatMap((t) => (t.messages ?? []).flatMap(mailCopies)).map(mailSnapshot)

// Runs `request` once per account, and arms an Undo that puts back exactly the accounts whose request
// went through, as they were. The Undo waits for every account to answer (a restore that ran first
// would be overwritten), so when one account fails the others can still be taken back: the error
// toast offers the Undo too. The toast is timed as a single account's (see raisePerAccountToast).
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
    /** The sender verdict Undo gives, taking back the action's. */
    undoScreen?: string | null
    /** Puts back on the list the given rows the action took off it, which the server won't list
     * again: the action's on Undo, held until its inverse lands, or an account's whose action was
     * refused. */
    putBack?: (rows: Thread[], inverted?: Promise<unknown>) => void
    /** Undoes it in an account, where putting its mail back as it was would not. */
    restore?: (account: string) => Promise<unknown>
  } = {},
) => {
  const groups = byAccount(threads)
  const snapshots = groups.map(([account, rows]) => [account, copySnapshot(rows)] as const)
  // Behind any Undo's inverse still to be sent (see afterUndoing).
  const settled = afterUndoing(() =>
    Promise.allSettled(groups.map(([account, rows]) => request(account, rows))),
  )
  const landed = settled.then((results) =>
    groups.filter((_, i) => results[i].status === 'fulfilled').map(([account]) => account),
  )
  let undone = false
  // The rows come back on the click. The mail is put back once every account has answered, and only
  // where the action went through: a refused account's is already as it was.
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
        // Rows that stayed on the list are read again for their folders; rows put back, by the hold.
        .then(() => {
          if (!putBack) return refreshThreads()
        }),
  )
  setUndoAction(undoAction)
  void settled.then((results) => {
    refreshCounts()
    // An account whose request was refused may have had some of its mail changed first: that is
    // put back as it was, since its Undo is gone.
    const refused = snapshots.filter((_, i) => results[i].status === 'rejected')
    refused.forEach(([account, mails]) => void restoreMails(account, mails).catch(() => {}))
    if (!refused.length || undone) return
    putBack?.(groups.filter((_, i) => results[i].status === 'rejected').flatMap(([, rows]) => rows))
    refreshThreads()
  })
  raisePerAccountToast(settled, done, undoAction)
}

const setThreadsSeen = (threads: Thread[], seen: boolean) => {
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
        applySeen(seen ? 0 : 1) // revert the optimistic update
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
    apply(flagged ? 0 : 1) // revert the optimistic update
    raiseError(error)
  })
}

const setThreadsSpam = (threads: Thread[], spam: boolean) =>
  fileThreads(threads, spam ? 'junk' : 'not_junk', { screenAction: spam ? null : 'Accepted' })

// Plurals of the single-thread messages, as the mailbox list does — it never prefixes a count.
const archiveThreads = (threads: Thread[]) => fileThreads(threads, 'archive')
const unarchiveThreads = (threads: Thread[]) => fileThreads(threads, 'unarchive')
const trashThreads = (threads: Thread[]) => fileThreads(threads, 'trash')

// The ticked threads, taken: an action on them clears the selection, as in a single account's list.
const takeSelected = () => {
  const rows = selectedRows.value
  resetSelections()
  return rows
}
const archiveSelected = () => archiveThreads(takeSelected())
const trashSelected = () => trashThreads(takeSelected())
const deleteSelected = () => confirmDelete(takeSelected())

const { pinThreads, pinMails } = useThreadPin()

// Back from waiting, the marks stay till the reader clears them, each row in its own account (see
// useClearReturned).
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

// Permanent delete, offered once the threads are already in Trash. Each row names its own account,
// and a stack never mixes accounts, so one request covers each confirmation. Only the copies in Trash
// go: the rest of the conversation lives on in the folders it was filed in.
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

// The copies a removal takes from the folder on screen: in Trash the trashed ones, in Drafts the
// drafts. The rest of the conversation lives on in the folders it was filed in.
const copiesHere = (rows: Thread[]) =>
  rows.flatMap((thread) =>
    (thread.messages ?? [])
      .flatMap(mailCopies)
      .filter((copy) => copy.mailboxes.some((m) => m.mailbox_id === thread.view_mailbox))
      .map((copy) => copy.name),
  )

// Drafts are discarded with an Undo rather than a confirmation: hidden here at once, deleted once
// the toast has passed. Nothing is sent before then, so Undo only has to show them again.
const discardDrafts = (rows: Thread[]) => {
  const names = copiesHere(rows)
  const keys = rows.map(threadKey)
  goToNextThreadOrClose(keys)
  closeComposeWindowFor(rows.flatMap(messageIds))
  // Only the drafts, as in a single account's list (see useThreadActions).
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

// Another folder reuses this component, so it starts over: unfiltered, from the top.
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

// The reader owns the open conversation's title, including messages fetched outside this list.
usePageTitle(() =>
  threadID
    ? ''
    : appDocumentTitle(
        `${unreadCount.value ? `(${unreadCount.value})` : ''} ${folderLabel.value}`,
        'Mail',
      ),
)

// Keep the merged list fresh: poll periodically and react to push events — new mail, or mail changed
// on another device — which can arrive for any account. Either way the newest window is merged into
// the list, preserving scroll.
const reloadInterval = ref<ReturnType<typeof setInterval>>()
const onNewMail = () => refreshThreads()
// The poll stands in for push: with the socket up, new mail and changes come through it (P8).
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

// The categories other than Primary, the newest mail first: a phone's cards, and a desktop's tab order.
const { cards: categoryCards, ready: categoryCardsReady } = useCategoryCards(
  () => folder === INBOX_FOLDER && 'unified',
  () => inboxTabs.value,
)
</script>

<style scoped></style>
