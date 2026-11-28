import { Checkbox } from 'frappe-ui'
import { Icon } from 'frappe-ui/experimental'
import { computed, h, ref, type ComputedRef, type Ref } from 'vue'

import { api, useMutation, type InputOf } from '@/api'
import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'
import { useMailRemoval } from '@/apps/mail/composables/useMailRemoval'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { FOLDER_ICON_COLOR_MAP } from '@/apps/mail/constants'
import { userStore, type MailboxRole } from '@/apps/mail/stores/user'
import type { Mail, Mailbox, Thread } from '@/apps/mail/types'
import {
  afterLanding,
  afterUndoing,
  commitAfterUndo,
  getIcon,
  raiseOptimisticToast,
  raisePromiseToast,
  undoOnClick,
  type ToastTiming,
} from '@/apps/mail/utils'
import { useDiscardingDrafts, useUndo } from '@/apps/mail/utils/composables'
import {
  actingOn,
  actOnConversations,
  undoActed,
  type Acted,
  type ConversationAction,
} from '@/apps/mail/utils/conversationActs'
import { folderTicks } from '@/apps/mail/utils/folderTicks'
import { canMoveToMailbox, commonMailboxIds } from '@/apps/mail/utils/mailboxTargets'
import { mailCopies, mailCopyIds, mailCopyNames } from '@/apps/mail/utils/mailCopies'
import { isReceived } from '@/apps/mail/utils/receivedMail'
import { snoozedMessage } from '@/apps/mail/utils/snoozeTimes'
import { translate as __ } from '@/platform/translation'

type SetSeenParams = {
  0?: string[]
  1?: string[]
}
interface MailThreadInstance {
  syncFlagged: (ids: string[], flagged: boolean) => void
  syncMailboxMembership: (mailboxId: string, isMember: boolean) => void
  removeMailFromView: (mailId: string) => {
    emptied: boolean
    rollback: () => void
  }
  conversationMessages: (threadId: string) => Mail[]
}

/**
 * List/reading-pane thread actions performed directly on mail ids (the full thread is loaded, so the
 * server doesn't need to resolve thread ids). Optimistic UI, undo and toasts live here too.
 */

/** A folder's own icon in its own colour, as a menu of folders draws it: Move to's, and search's. */
export const folderIcon = (
  mailbox: Parameters<typeof getIcon>[0] & { color?: keyof typeof FOLDER_ICON_COLOR_MAP | null },
) =>
  h(Icon, {
    name: getIcon(mailbox),
    class: mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined,
  })

/**
 * The confirmation for deleting threads for good: how many, that it can't be undone, and a button
 * that says "Delete Forever" in red rather than "Confirm".
 */
export const deleteForeverOptions = (count: number, onConfirm: () => void) => ({
  title:
    count === 1
      ? __('Delete this conversation forever?')
      : __('Delete {0} conversations forever?', [count]),
  message:
    count === 1
      ? __('Its messages in this folder are deleted permanently. This can’t be undone.')
      : __('Their messages in this folder are deleted permanently. This can’t be undone.'),
  icon: 'lucide-alert-triangle',
  theme: 'red' as const,
  // Cancel, with no handler of its own, just closes the dialog.
  actions: [
    { label: __('Cancel'), variant: 'subtle' as const },
    {
      label: __('Delete Forever'),
      variant: 'solid' as const,
      theme: 'red' as const,
      onClick: onConfirm,
    },
  ],
})

export function useThreadActions(deps: {
  rows: ComputedRef<Thread[]>
  mailbox: ComputedRef<string>
  threadID: ComputedRef<string>
  selections: Ref<string[]>
  mailThreadRef: Ref<MailThreadInstance | null>
  // Refetch only the first window, replacing the list and scrolling to top (mailbox switch, undo, …).
  resetThreads: (reloadMailboxes?: boolean, mailboxRoles?: MailboxRole[]) => void
  // Refresh selections + sidebar counts only, without refetching the loaded list.
  syncAfterAction: () => void
  // Drop the given threads from the loaded list optimistically; returns the removed rows for undo.
  removeThreadsFromList: (threadIds: string[]) => Thread[]
  // Re-insert threads at their sorted position (undo of a move/junk) without jumping to top. Given the
  // Undo's inverse, the rows are held on the list until it lands and the list is read again: they
  // come back on the click, before the server lists them.
  restoreThreadsToList: (threads: Thread[], inverted?: Promise<unknown>) => void
  // Refetch the first window if an optimistic removal emptied the list while more threads exist. Call
  // only after the server mutation lands, or the refetch returns the not-yet-removed rows.
  refillIfEmpty: () => void
  goToMailbox: () => void
  goToNextThreadOrMailbox: (excludedThreads?: string[]) => void
}) {
  const {
    rows,
    mailbox,
    threadID,
    selections,
    mailThreadRef,
    resetThreads,
    syncAfterAction,
    removeThreadsFromList,
    restoreThreadsToList,
    refillIfEmpty,
    goToMailbox,
    goToNextThreadOrMailbox,
  } = deps
  const store = userStore()
  const { mailboxes } = store
  const { setUndoAction, retireUndoAction, undo } = useUndo()
  const { holdDraft, releaseDraft } = useDiscardingDrafts()
  const screener = useScreener()

  // The loaded rows behind the current selection. In Search each row is itself a mail rather than
  // a thread summary, but it carries its mailboxes all the same (that's the folder tag on the
  // row), so the folder menus can ask where a selection sits without caring which of the two it is.
  const selectedRows = computed<Thread[]>(() =>
    (rows.value ?? []).filter((t: Thread) => selections.value.includes(t.thread_id)),
  )

  const rowsOf = (threadIds: string[]) =>
    (rows.value ?? []).filter((t: Thread) => threadIds.includes(t.thread_id))

  // An action names conversations, and the server reaches their messages, every copy included (see
  // suite/mail/conversation_actions.py); a search names the copies of the messages it found (D4). A
  // conversation the list holds no row for — opened from a link, or paged away — goes by its id
  // alone: asked of the list, its actions once sent no ids and still said they had worked.
  //
  // What an action names is read off the rows as they are when it is asked for: a search's matches
  // leave with their rows, which an action taking them off the list does before it is sent.
  const named = (threadIds: string[]) => {
    const listed = rowsOf(threadIds)
    const unlisted = threadIds.flatMap((thread_id) =>
      listed.some((t) => t.thread_id === thread_id) ? [] : [{ thread_id }],
    )
    return {
      account: store.accountId,
      view: mailbox.value,
      ...actingOn(mailbox.value, [...listed, ...unlisted]),
    }
  }
  const act = (
    conversations: ReturnType<typeof named>,
    action: ConversationAction,
    options: {
      mailbox?: string
      until?: string
      leaves?: string | null
      screen_action?: 'Spam' | 'Accepted' | null
    } = {},
  ) => actOnConversations({ ...conversations, action, ...options })

  /** The composer window gives up a draft whose thread is being trashed, junked or deleted. */
  const closeComposeWindowHolding = (threadIds: string[]) =>
    closeComposeWindowFor([
      ...rowsOf(threadIds).flatMap((t) => t.draft_ids),
      ...threadIds.flatMap((id) =>
        (mailThreadRef.value?.conversationMessages(id) ?? []).flatMap((m) =>
          m.draft ? [m.id] : [],
        ),
      ),
    ])

  const setSeen = useMutation(api.mail.messages.seen)
  async function setSeenSubmit({ ids, seen }: { ids: string[]; seen: boolean }) {
    const input: InputOf<typeof api.mail.messages.seen> = {
      account: store.accountId,
      ids,
      seen,
    }
    await setSeen.run(input)
    await mailboxes.refetch().catch(() => {})
  }

  const setFlagged = useMutation(api.mail.messages.flag)
  async function setFlaggedSubmit({ ids, flagged }: { ids: string[]; flagged: boolean }) {
    const input: InputOf<typeof api.mail.messages.flag> = {
      account: store.accountId,
      ids,
      flagged,
    }
    await setFlagged.run(input)
  }

  // Archive, Move, Junk, Not junk and Trash all go through one request, which files each message of
  // the conversation by the folder rules (suite/mail/filing.py): mail you received goes where it is
  // filed, your sent mail never leaves Sent but by Trash, and a draft is never filed. `leaves` names
  // the list the conversation leaves, so the client policy takes its rows off at once.
  const fileMails = useMutation(api.mail.messages.file)
  // Behind any Undo's inverse still to be sent (see afterUndoing), as is every write here that files
  // mail; an inverse is sent straight.
  const fileMailsSubmit = (input: Omit<InputOf<typeof api.mail.messages.file>, 'account'>) => {
    const account = store.accountId
    return afterUndoing(() => fileMails.run({ account, ...input }))
  }

  // Where the selection can go, read off the selection itself rather than off the open mailbox —
  // so the menu is just as answerable in Search and Starred, which are queries and not mailboxes.
  // In a plain mailbox the two agree: every row there is in it, so it subtracts itself.
  const moveToOptions = computed(() => {
    const filedIn = commonMailboxIds(selectedRows.value)
    return mailboxes.data
      ?.filter((m) => canMoveToMailbox(m.id, filedIn, store.mailboxIds))
      .map((m) => ({
        label: m._name,
        icon: folderIcon(m),
        onClick: () =>
          handleMoveThreads({
            [m.id]: selections.value,
          }),
      }))
  })
  // Drafts offers only Discard: a draft is never moved or filed.
  const showMoveTo = computed(
    () =>
      !!selections.value.length &&
      mailbox.value !== store.mailboxIds.drafts &&
      !!moveToOptions.value?.length,
  )
  // Restores each mail to an exact snapshot (mailbox set + junk) — used to undo a move precisely.
  type MailSnapshot = {
    id: string
    mailbox_ids: string[]
    junk: 0 | 1
  }
  const setMailsMailboxes = useMutation(api.mail.messages.setFolders)
  async function setMailsMailboxesSubmit({
    mails,
    screen_action,
  }: {
    mails: MailSnapshot[]
    screen_action?: string | null
  }) {
    const input: InputOf<typeof api.mail.messages.setFolders> = {
      account: store.accountId,
      mails,
      screen_action,
    }
    await setMailsMailboxes.run(input)
  }
  // The selection's Folders menu: a box per folder it can be filed in (the Inbox, Archive and your
  // own), ticked where every selected thread is, half-ticked where some are, greyed where unticking
  // would leave a message in no folder. Not offered where filing is not what a list is for: search
  // and Starred are queries, and mail comes out of Junk and Trash by a move.
  const showFolders = computed(
    () =>
      !!selections.value.length &&
      ![
        'search',
        'starred',
        store.mailboxIds.junk,
        store.mailboxIds.trash,
        store.mailboxIds.drafts,
      ].includes(mailbox.value),
  )
  const folderOptions = computed(() => {
    if (!showFolders.value) return []
    const folders = (mailboxes.data ?? []).filter(
      (m) => !m.role || ['inbox', 'archive'].includes(m.role),
    )
    const ticks = folderTicks(
      rowsOf(selections.value),
      folders.map((m) => m.id),
    )
    return folders.map((m, i) => {
      const { ticked, removable } = ticks[i]
      const blocked = ticked === 'all' && !removable
      return {
        label: m._name,
        slots: {
          prefix: () =>
            h(Checkbox, {
              modelValue: ticked === 'all',
              indeterminate: ticked === 'some',
              disabled: blocked,
              class: 'pointer-events-none',
            }),
        },
        disabled: blocked,
        keepOpen: true,
        onClick: (event?: Event) => {
          event?.preventDefault()
          if (blocked) return
          // A half-ticked folder takes the whole selection; a ticked one lets it go.
          if (ticked === 'all') handleRemoveThreadsFromMailbox(m.id, selections.value)
          else void handleAddThreadsToMailbox(m.id, selections.value)
        },
      }
    })
  })
  const mailboxEntry = (mailboxId: string): Mailbox | null => {
    const mb = mailboxes.data?.find((m) => m.id === mailboxId)
    return mb
      ? {
          mailbox: mb.name,
          mailbox_id: mb.id,
          mailbox_name: mb._name,
        }
      : null
  }

  // Optimistically reflect an add/remove of a mailbox on the loaded list rows (thread summary + its
  // nested messages) so MailListItem's folder tags update immediately, without waiting for a refetch.
  // Mirrors MailThread.syncMailboxMembership, which does the same for the open thread's reading pane.
  const syncListMailboxMembership = (mailboxId: string, threadIds: string[], add: boolean) => {
    const entry = mailboxEntry(mailboxId)
    if (!entry) return
    const without = <T extends { mailbox_id: string }>(folders: T[]) =>
      folders.filter((m) => m.mailbox_id !== mailboxId)
    rowsOf(threadIds).forEach((t: Thread) => {
      if (add) {
        if (!t.mailboxes.some((m) => m.mailbox_id === mailboxId)) t.mailboxes.push({ ...entry })
        if (!t.filed_in.some((m) => m.mailbox_id === mailboxId)) t.filed_in.push({ ...entry })
        if (!t.folder_ids.includes(mailboxId)) t.folder_ids.push(mailboxId)
      } else {
        if (t.mailboxes.length > 1) t.mailboxes = without(t.mailboxes)
        t.filed_in = without(t.filed_in)
        t.folder_ids = t.folder_ids.filter((id) => id !== mailboxId)
      }
    })
  }

  // Undo of a change to a conversation's folders: each message back as it was, once the change has
  // landed (nothing, if it was refused), and the tags on the list and the open thread with it.
  const undoFolderChange = (forward: Promise<Acted>, revert: () => void, success: string) =>
    afterLanding(forward, () => {
      setUndoAction(undefined)
      revert()
      void forward.then((acted) =>
        raiseOptimisticToast(
          undoActed(acted).then(() => syncAfterAction()),
          { onClick: success },
        ),
      )
    })

  const addThreadsToMailbox = (mailboxId: string, threadIds: string[]) => {
    const mailboxName = mailboxes.data?.find((m) => m.id === mailboxId)?._name ?? ''

    // The threads stay in the current view (only gain another mailbox) — no list refetch; toggle the
    // folder tag on the list rows + the open thread. Applied before the request, reverted on failure.
    const sync = (add: boolean) => {
      syncListMailboxMembership(mailboxId, threadIds, add)
      if (threadID.value && threadIds.includes(threadID.value))
        mailThreadRef.value?.syncMailboxMembership(mailboxId, add)
    }
    sync(true)
    setUndoAction(undefined)
    const forward = act(named(threadIds), 'add_to_folder', { mailbox: mailboxId }).then(
      (acted) => {
        syncAfterAction()
        return acted
      },
      (error) => {
        sync(false)
        setUndoAction(undefined)
        throw error
      },
    )
    setUndoAction(
      undoFolderChange(
        forward,
        () => sync(false),
        threadIds.length === 1
          ? __('Conversation removed from {0}', [mailboxName])
          : __('Conversations removed from {0}', [mailboxName]),
      ),
    )
    const success =
      threadIds.length === 1
        ? __('Conversation added to {0}', [mailboxName])
        : __('Conversations added to {0}', [mailboxName])
    raiseOptimisticToast(forward, { onClick: success }, undo)
    return forward.then(
      () => true,
      () => false,
    )
  }
  const handleRemoveThreadsFromMailbox = (mailboxId: string, threadIds: string[]) => {
    // Only threads with mail in this mailbox; the server takes a message out of it only where it is
    // somewhere else too, never orphaning one.
    const touched = rowsOf(threadIds)
      .filter((t) => t.folder_ids.includes(mailboxId))
      .map((t) => t.thread_id)
    if (!touched.length) return

    // Removing from the current mailbox drops the rows from the view; removing from another mailbox
    // leaves them here (they just lose that membership).
    const isCurrentMailbox = mailboxId === mailbox.value
    let removedThreads: Thread[] = []
    const sync = (add: boolean) => {
      syncListMailboxMembership(mailboxId, touched, add)
      if (threadID.value && touched.includes(threadID.value))
        mailThreadRef.value?.syncMailboxMembership(mailboxId, add)
    }
    const applyRemove = () => {
      if (!isCurrentMailbox) return sync(false)
      if (threadID.value && touched.includes(threadID.value)) goToNextThreadOrMailbox(touched)
      removedThreads = removeThreadsFromList(touched)
    }
    const revertRemove = () => {
      if (!isCurrentMailbox) return sync(true)
      if (removedThreads.length) restoreThreadsToList(removedThreads)
    }
    const conversations = named(touched)
    applyRemove() // optimistic: row/tag dropped before the request

    setUndoAction(undefined)
    const forward = act(conversations, 'remove_from_folder', { mailbox: mailboxId }).then(
      (acted) => {
        syncAfterAction()
        refillIfEmpty()
        return acted
      },
      (error) => {
        revertRemove()
        setUndoAction(undefined)
        throw error
      },
    )
    const mailboxName = mailboxes.data?.find((m) => m.id === mailboxId)?._name ?? ''
    const success =
      touched.length === 1
        ? __('Conversation removed from {0}', [mailboxName])
        : __('Conversations removed from {0}', [mailboxName])
    setUndoAction(
      undoFolderChange(
        forward,
        revertRemove,
        touched.length === 1 ? __('Conversation added back') : __('Conversations added back'),
      ),
    )
    raiseOptimisticToast(forward, { onClick: success }, undo)
  }
  const showJunkOrDeleteThreads = ref(false)
  const threadsToBeDeleted = ref<string[]>([])

  // In Drafts the bin discards: a draft is one's own unsent text, let go for good rather than filed
  // in Trash, and taken back with Undo rather than confirmed up front (see discardDrafts).
  const isDraftsList = computed(() => mailbox.value === store.mailboxIds.drafts)
  // Marking as Junk is reversible (and may still prompt to block per the account setting), so it
  // runs inline with no confirmation; only the destructive delete keeps a confirmation dialog.
  const junkOrDeleteThreads = (threadIDs: string[], isJunk: boolean) => {
    if (!threadIDs?.length) return
    if (isJunk)
      return handleSetSpamStatus({
        1: threadIDs,
      })
    if (isDraftsList.value) return discardDrafts(threadIDs)
    threadsToBeDeleted.value = threadIDs
    showJunkOrDeleteThreads.value = true
  }
  const handleDeleteConfirmed = () => {
    handleDeleteThreads(threadsToBeDeleted.value)
    showJunkOrDeleteThreads.value = false
  }
  // Says how many and that it is for good, and the button says what it does: a Confirm under a
  // question had the reader agree to something the dialog never named.
  const junkOrDeleteThreadsOptions = computed(() =>
    deleteForeverOptions(threadsToBeDeleted.value.length, handleDeleteConfirmed),
  )
  const bulkDelete = useMutation(api.mail.messages.delete)
  async function bulkDeleteSubmit({ names }: { names: string[] }) {
    const input: InputOf<typeof api.mail.messages.delete> = {
      names,
    }
    await afterUndoing(() => bulkDelete.run(input))
  }

  // Removes the given threads from the loaded list and returns them (so an undo can re-insert the exact
  // rows in place). Empty for the search/starred path, which resets instead.
  const handleSuccessAndRemoveFromList = (
    thread_ids: string[] | SetSeenParams,
    excludeCommonMailboxes: boolean = true,
  ): Thread[] => {
    // In search/starred, membership is server-determined (a moved thread may still be starred / still
    // match the query), so reset to top and let the server decide rather than removing locally.
    if (excludeCommonMailboxes && ['search', 'starred'].includes(mailbox.value)) {
      resetThreads()
      return []
    }
    if (!Array.isArray(thread_ids)) thread_ids = Object.values(thread_ids).flat()
    // Navigate off a removed open thread before dropping it, so the "next thread" is resolved
    // against the still-complete list.
    if (threadID.value && thread_ids.includes(threadID.value)) goToNextThreadOrMailbox(thread_ids)
    const removed = removeThreadsFromList(thread_ids)
    syncAfterAction()
    return removed
  }
  const handleSetSeen = (threadIDs: SetSeenParams, silent = false, mailIds?: string[]) => {
    const seen = Object.keys(threadIDs)[0] === '1'
    const selectedThreads = Object.values(threadIDs).flat()
    // The reading pane passes explicit ids and has already decided a change is needed; the thread-level
    // `seen` flag only reflects the current mailbox, so it can't gate a whole-conversation update.
    if (
      !mailIds &&
      selectedThreads.every(
        (thread_id) =>
          rows.value?.find((t: Thread) => t.thread_id === thread_id)?.seen === (seen ? 1 : 0),
      )
    )
      return

    // Apply optimistically so a quick reopen sees the new seen state immediately — waiting for the
    // server round-trip would leave the thread's messages stale (no auto mark-as-read / unseen marker).
    // (No-op for threads not in the list, e.g. one opened from a link.) Snapshot the
    // prior state first so a failure can roll it back.
    const conversations = named(selectedThreads)
    const seenSnapshot = rowsOf(selectedThreads).map((t: Thread) => ({ thread: t, prev: t.seen }))
    seenSnapshot.forEach(({ thread }) => (thread.seen = seen ? 1 : 0))
    const rollback = () => seenSnapshot.forEach(({ thread, prev }) => (thread.seen = prev))
    if (!seen && threadID.value && selectedThreads.includes(threadID.value)) goToMailbox()

    // Seen applies to the whole conversation (every mailbox) so the state stays consistent. The
    // reading pane names the messages it shows; the list names conversations.
    const forward = () =>
      mailIds
        ? setSeenSubmit({ ids: mailIds, seen })
        : act(conversations, seen ? 'read' : 'unread').then(() => {
            mailboxes.refetch().catch(() => {})
          })

    // The auto mark-as-read on opening a thread is silent (no toast); still roll back on failure.
    if (silent) return void forward().catch(() => rollback())

    // The seen flag already flipped — confirm immediately; roll back + error toast only if it fails.
    const success =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [seen ? __('read') : __('unread')])
        : __('Conversations marked as {0}', [seen ? __('read') : __('unread')])
    raiseOptimisticToast(
      forward().catch((error) => {
        rollback()
        throw error
      }),
      { onClick: success },
    )
  }

  // "Mark Unread from Here" (set_mails_seen) marks messages of the open conversation unread: its row
  // reads unread at once, so reopening shows it so without a full reload.
  const handleSyncUnseen = (ids: string[]) =>
    rows.value?.forEach((thread: Thread) => {
      if (thread.thread_id === threadID.value || ids.includes(thread.id)) thread.seen = 0
    })
  const setFlaggedByThreadIDs = (threadIDs: string[], flagged: boolean) => {
    setUndoAction(undefined)
    const touched = rowsOf(threadIDs)
    // Starring marks the row's own message; unstarring clears every star in the conversation, or
    // it would stay in Starred by an older one (see conversation_actions.reached_by).
    const forward = act(named(threadIDs), flagged ? 'star' : 'unstar')
    forward.catch(() => {})
    // Starring a screened thread accepts its sender; the toast's Undo unstars it too.
    if (flagged)
      screener.acceptWithUndo(touched, () => void forward.then(undoActed).catch(() => {}))
  }

  // Moving: non-sent mails move to the target; sent mails keep only Sent + the target (other
  // memberships dropped) — except for junk/trash, which move everything.
  const moveThreads = (threadIDs: Record<string, string[]>) => {
    const selectedThreads = Object.values(threadIDs).flat()
    if (!selectedThreads.length) return

    // Moving to Junk is the same as Mark as Junk: no undo, offer to block the sender instead.
    if (Object.keys(threadIDs).length === 1 && Object.keys(threadIDs)[0] === store.mailboxIds.junk)
      return handleSetSpamStatus({
        1: selectedThreads,
      })
    const originOf = (tid: string): string | undefined =>
      rows.value?.find((t: Thread) => t.thread_id === tid)?.mailboxes[0]?.mailbox_id
    const originalState: Record<string, string[]> = {}
    for (const tid of selectedThreads) {
      const key = originOf(tid)
      if (key) (originalState[key] ??= []).push(tid)
    }
    if (JSON.stringify(originalState) === JSON.stringify(threadIDs)) return
    closeComposeWindowHolding(selectedThreads)
    const movesAll = (t: string) => [store.mailboxIds.junk, store.mailboxIds.trash].includes(t)

    // In Sent, a non-junk/trash move leaves the sent copies in Sent; in Starred, any move other than to
    // Trash keeps a non-junk/trash copy (and the flag), so the thread stays starred — either way the
    // row stays in the list.
    const keptInList =
      (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') &&
      Object.keys(threadIDs).every((t) => !movesAll(t))
    // Only Search stays server-reconciled: its membership is a text query we can't re-evaluate locally.
    // Starred's rule (a non-junk/trash copy AND some flagged message) is computable from the loaded
    // thread, so a move to Trash removes the row optimistically below.
    const reconcileView = !keptInList && mailbox.value === 'search'
    // One filing per target: the server decides what each message does (sent mail keeps Sent, a draft
    // stays in Drafts, Junk and Trash are their own rules).
    const leaves = keptInList || reconcileView ? null : mailbox.value
    const moves = Object.entries(threadIDs).map(([target, tids]) => {
      const conversations = named(tids)
      return () => act(conversations, 'move', { mailbox: target, leaves })
    })
    const send = () => actAll(moves)
    const undoAll = (acted: Acted[]) => Promise.all(acted.map(undoActed))

    // Optimistic (plain mailbox, or a Starred thread leaving via Trash): drop the rows now, before any
    // request fires. Captured so a failure can restore them in place, and so undo can re-insert them.
    // Pass excludeCommonMailboxes=false so the removal also applies in Starred (Search never reaches
    // here — it's reconcileView).
    let removedThreads: Thread[] = []
    if (!keptInList && !reconcileView)
      removedThreads = handleSuccessAndRemoveFromList(threadIDs, false)
    const moveToMailboxName = mailboxes.data?.find((m) => m.id === Object.keys(threadIDs)[0])?._name
    const movedBack =
      selectedThreads.length === 1 ? __('Conversation moved back') : __('Conversations moved back')
    const success =
      selectedThreads.length === 1
        ? __('Conversation moved to {0}', [moveToMailboxName])
        : __('Conversations moved to {0}', [moveToMailboxName])

    // Drop any prior undo so it isn't triggerable while this action is in flight.
    setUndoAction(undefined)
    if (!keptInList && !reconcileView) {
      // Optimistic path: confirm immediately, arm undo now, fire the request in the background.
      let undone = false
      const forwardPromise = send().then(
        (acted) => {
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
          return acted
        },
        (error) => {
          // Roll back the optimistic UI now (unless Undo already put the rows back); the server
          // put back what it had moved.
          if (!undone) restoreThreadsToList(removedThreads)
          setUndoAction(undefined)
          throw error
        },
      )
      setUndoAction(
        undoOnClick(
          forwardPromise,
          (inverted) => {
            undone = true
            restoreThreadsToList(removedThreads, inverted)
            setUndoAction(undefined)
            raiseOptimisticToast(inverted, { onClick: movedBack })
          },
          () =>
            forwardPromise
              .then(undoAll)
              .then(() => mailboxes.refetch().catch(() => {}))
              .catch((error) => {
                removeThreadsFromList(removedThreads.map((t) => t.thread_id))
                throw error
              }),
        ),
      )
      raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
      return forwardPromise.then(
        () => true,
        () => false,
      )
    }
    if (keptInList) {
      // The rows stay (Sent keeps its sent copy; a Starred thread keeps a non-junk/trash copy); their
      // folder tags change once the list is read again.
      const forwardPromise = send().then(
        (acted) => {
          mailboxes.refetch().catch(() => {})
          return acted
        },
        (error) => {
          setUndoAction(undefined)
          throw error
        },
      )
      setUndoAction(
        afterLanding(forwardPromise, () => {
          setUndoAction(undefined)
          const restore = forwardPromise
            .then(undoAll)
            .then(() => mailboxes.refetch().catch(() => {}))
          // Said once it lands: the folder tags change back only then.
          raiseOptimisticToast(restore, { onAnswer: movedBack })
        }),
      )
      raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
      return forwardPromise.then(
        () => true,
        () => false,
      )
    }

    // Reconcile (Search only): membership is a server-side text query, so the list changes once the
    // server responds — keep the loading → success toast.
    const action = async () => {
      const acted = await send()
      handleSuccessAndRemoveFromList(threadIDs)
      setUndoAction(() => {
        const undoAction = async () => {
          await undoAll(acted)
          resetThreads()
          mailboxes.refetch().catch(() => {})
        }
        raisePromiseToast(undoAction, __('Undoing…'), movedBack)
      })
      mailboxes.refetch().catch(() => {})
    }
    const loading = __('Moving to {0}…', [moveToMailboxName])
    return raisePromiseToast(async () => (await action(), true), loading, success, undo).then(
      (done) => !!done,
    )
  }

  // Several actions as one: refused in part, the parts that landed are taken back, so a move to two
  // folders never stops half done.
  const actAll = async (sends: (() => Promise<Acted>)[]) => {
    const settled = await Promise.allSettled(sends.map((send) => send()))
    const acted = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    const refused = settled.find((result) => result.status === 'rejected')
    if (!refused) return acted
    await Promise.all(acted.map(undoActed)).catch(() => {})
    throw refused.reason
  }

  // Archive and Unarchive file a conversation in place: the rows leave only the list named as left,
  // and Undo puts each message back exactly. `told` is what the toast says and when: on the click
  // where the outcome is already known, or read off the server's answer where only that can say.
  const fileInPlace = (
    action: 'archive' | 'unarchive' | 'snooze' | 'unsnooze',
    threadIds: string[],
    leaves: boolean,
    told: ToastTiming<{ left_inbox: boolean }>,
    until?: string,
  ) => {
    if (!threadIds.length) return
    setUndoAction(undefined)
    const conversations = named(threadIds)
    const removed = leaves ? handleSuccessAndRemoveFromList(threadIds, false) : []
    let undone = false
    const forward = act(conversations, action, {
      until,
      leaves: leaves ? mailbox.value : null,
    }).then(
      (acted) => {
        mailboxes.refetch().catch(() => {})
        if (leaves) refillIfEmpty()
        else if (mailbox.value === 'search') resetThreads()
        // Rows that stay are let go of, as a list's other actions do.
        if (!leaves) syncAfterAction()
        return acted
      },
      (error) => {
        // The server put back what it had filed before refusing the rest.
        if (!undone) restoreThreadsToList(removed)
        setUndoAction(undefined)
        throw error
      },
    )
    setUndoAction(
      undoOnClick(
        forward,
        (inverted) => {
          undone = true
          restoreThreadsToList(removed, inverted)
          setUndoAction(undefined)
          // Rows that left come back on the click; rows that stayed change back once it lands.
          const movedBack =
            threadIds.length > 1 ? __('Conversations moved back') : __('Conversation moved back')
          raiseOptimisticToast(inverted, leaves ? { onClick: movedBack } : { onAnswer: movedBack })
        },
        // An undone unsnooze waits again for its time (see conversation_actions.undo).
        () =>
          forward.then(undoActed).then(() => {
            mailboxes.refetch().catch(() => {})
            if (mailbox.value === 'search') resetThreads()
          }),
      ),
    )
    raiseOptimisticToast(forward, told, undo)
    return forward.then(
      () => true,
      () => false,
    )
  }

  // Archive clears the Inbox: the conversation's received mail swaps Inbox for Archive, or just gains
  // Archive where it wasn't in the Inbox, and your own mail stays where it is. So only the Inbox loses
  // the row; archived from a folder of yours, Sent or Starred the conversation stays put, and the
  // toast says it was added to Archive rather than archived. A row leaving the Inbox, Junk or Trash
  // is archived for certain, so its toast comes with the click; elsewhere the answer decides.
  const archiveThreads = (threadIds: string[]) => {
    const leaves = [store.mailboxIds.inbox, store.mailboxIds.junk, store.mailboxIds.trash].includes(
      mailbox.value,
    )
    const archived =
      threadIds.length > 1 ? __('Conversations archived') : __('Conversation archived')
    return fileInPlace(
      'archive',
      threadIds,
      leaves,
      leaves
        ? { onClick: archived }
        : { onAnswer: (filed) => (filed.left_inbox ? archived : __('Added to Archive')) },
    )
  }

  // Archive reversed: the received mail goes back from Archive to the Inbox, every other folder kept,
  // and your own mail stays where it is. Only Archive loses the row.
  const unarchiveThreads = (threadIds: string[]) =>
    fileInPlace('unarchive', threadIds, mailbox.value === store.mailboxIds.archive, {
      onClick:
        threadIds.length > 1 ? __('Conversations unarchived') : __('Conversation unarchived'),
    })

  // A conversation waits in Snoozed until a chosen time (suite/mail/reminders.py). It leaves the Inbox
  // and Archive lists; in Starred or a folder of yours it stays. Asked of what is already snoozed, this
  // only changes the time, and the row stays.
  const snoozeThreads = (threadIds: string[], until: string) =>
    fileInPlace(
      'snooze',
      threadIds,
      [store.mailboxIds.inbox, store.mailboxIds.archive].includes(mailbox.value),
      { onClick: snoozedMessage(threadIds.length, until) },
      until,
    )

  const unsnoozeThreads = (threadIds: string[]) =>
    fileInPlace('unsnooze', threadIds, mailbox.value === store.mailboxIds.snoozed, {
      onClick: threadIds.length > 1 ? __('Conversations unsnoozed') : __('Conversation unsnoozed'),
    })

  const setSpamStatus = (threadIDs: SetSeenParams) => {
    const selectedThreads = Object.values(threadIDs).flat()
    const originalState = getOriginalState(selectedThreads, 'junk')
    if (JSON.stringify(originalState) === JSON.stringify(threadIDs)) return
    closeComposeWindowHolding(selectedThreads)
    const spam = Object.keys(threadIDs)[0] === '1'

    // Marking as Junk only marks the mail: blocking the sender is its own action. Not Junk still
    // accepts the sender, in the SAME call as the mail change (no second request, no undo race); undo
    // flips it, also in the same call as the mailbox restore.
    const screenForward = spam ? null : 'Accepted'

    // Only Search stays server-reconciled. Starred is computable: junking removes the last non-junk copy
    // (→ the thread leaves), so junk there is optimistic; the rare Not-Junk-in-Starred keeps a non-junk
    // copy (→ stays starred), so leave that one reconciled.
    // Sent keeps the conversation either way: your sent mail is never junked.
    // In Starred too: your own mail is never junked, and may be what keeps the thread starred.
    const reconcileView =
      mailbox.value === 'search' ||
      mailbox.value === store.mailboxIds.sent ||
      mailbox.value === 'starred'
    const conversations = named(selectedThreads)
    const forward = () =>
      act(conversations, spam ? 'junk' : 'not_junk', {
        screen_action: screenForward,
        leaves: reconcileView ? null : mailbox.value,
      })

    // Optimistic (plain mailbox, or junking a Starred thread): drop the rows now, before the request.
    // excludeCommonMailboxes=false so the removal also applies in Starred. Captured for rollback + undo.
    let removedThreads: Thread[] = []
    if (!reconcileView) removedThreads = handleSuccessAndRemoveFromList(threadIDs, false)
    // Undo flips the junk status back — name the resulting state, like the forward toast does.
    const restored =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Not Junk') : __('Junk')])
        : __('Conversations marked as {0}', [spam ? __('Not Junk') : __('Junk')])
    const success =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Junk') : __('Not Junk')])
        : __('Conversations marked as {0}', [spam ? __('Junk') : __('Not Junk')])

    // Drop any prior undo so it isn't triggerable while this action is in flight.
    setUndoAction(undefined)
    if (!reconcileView) {
      // Optimistic path: confirm immediately, arm undo now, fire in the background.
      let undone = false
      const forwardPromise = forward().then(
        (acted) => {
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
          return acted
        },
        (error) => {
          // The server is unchanged on failure, so just restore the UI.
          if (!undone) restoreThreadsToList(removedThreads)
          setUndoAction(undefined)
          throw error
        },
      )
      setUndoAction(
        undoOnClick(
          forwardPromise,
          (inverted) => {
            undone = true
            restoreThreadsToList(removedThreads, inverted)
            setUndoAction(undefined)
            raiseOptimisticToast(inverted, { onClick: restored })
          },
          () =>
            forwardPromise
              .then(undoActed)
              .then(() => mailboxes.refetch().catch(() => {}))
              .catch((error) => {
                removeThreadsFromList(removedThreads.map((t) => t.thread_id))
                throw error
              }),
        ),
      )
      return raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
    }

    // Reconcile (search/starred/sent): the list only changes once the server responds. Sent keeps the
    // conversation — your reply is never junked — so the open thread stays put there.
    const action = async () => {
      const acted = await forward()
      // Sent and Starred keep the conversation and its open thread (your reply, starred or not, is
      // never junked), but the mail you received is junked now: it leaves the open thread, as it
      // would on reading the conversation again.
      let unjunkPane = () => {}
      if (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') {
        resetThreads()
        if (spam && threadID.value && selectedThreads.includes(threadID.value)) {
          const rollbacks = (mailThreadRef.value?.conversationMessages(threadID.value) ?? [])
            .filter((m) => isReceived(m, store.mailboxIds.sent))
            .map((m) => mailThreadRef.value?.removeMailFromView(m.id).rollback)
          // Last out, first back: each put back where it stood before the ones after it left.
          unjunkPane = () => [...rollbacks].reverse().forEach((rollback) => rollback?.())
        }
      } else handleSuccessAndRemoveFromList(threadIDs)
      setUndoAction(() => {
        const undoAction = async () => {
          unjunkPane()
          await undoActed(acted)
          resetThreads()
          mailboxes.refetch().catch(() => {})
        }
        raisePromiseToast(undoAction, __('Undoing…'), restored)
      })
      mailboxes.refetch().catch(() => {})
    }
    const loading = spam ? __('Marking as Junk…') : __('Marking as Not Junk…')
    raisePromiseToast(action, loading, success, undo)
  }
  const handleDeleteThreads = (thread_ids: string[]) => {
    if (!thread_ids?.length) return
    closeComposeWindowHolding(thread_ids)

    // Optimistic: drop the rows now (excludeCommonMailboxes=false removes locally even in
    // search/starred — a hard delete is unambiguous). No undo; restore the rows if the request fails.
    // The server deletes the conversations' mail in this folder (see conversation_actions).
    const forward = act(named(thread_ids), 'delete', { leaves: mailbox.value })
    const removed = handleSuccessAndRemoveFromList(thread_ids, false)
    const landed = forward
      .then(() => refillIfEmpty())
      .catch((error) => {
        if (removed.length) restoreThreadsToList(removed)
        throw error
      })
    raiseOptimisticToast(landed, {
      onClick: thread_ids.length === 1 ? __('Conversation deleted') : __('Conversations deleted'),
    })
  }

  // Drafts leave the list at once and are deleted once the toast's Undo has passed; Undo puts the
  // rows back and sends nothing. Only the copies in Drafts go: a reply draft's conversation stays.
  const discardDrafts = (thread_ids: string[]) => {
    if (!thread_ids?.length) return
    closeComposeWindowHolding(thread_ids)
    const removed = handleSuccessAndRemoveFromList(thread_ids, false)
    // Removing from the list only names the rows; the list hides them because their drafts are held
    // as discarding, until the delete lands or Undo lets them go. Only the drafts: the mail they
    // answer is not being discarded, and held too it took the conversation off every other list.
    const held = removed.flatMap((thread) => thread.draft_ids)
    const names = held.map((id) => `${store.accountId}|${id}`)
    held.forEach(holdDraft)
    const restore = () => {
      held.forEach(releaseDraft)
      if (removed.length) restoreThreadsToList(removed)
    }
    commitAfterUndo({
      message: thread_ids.length === 1 ? __('Draft discarded') : __('Drafts discarded'),
      removal: { kind: 'messages', names },
      onSent: refillIfEmpty,
      restore,
      undoSlot: { set: (action) => setUndoAction(action), retire: retireUndoAction },
    })
  }

  // ── Per-message (single mail) actions from the reading pane ─────────────────────────────────────
  // The orchestration is shared with the merged All Inboxes list (see useMailRemoval); what differs is
  // where the pane goes when a thread empties, and how a removed row is put back — Sent and Drafts
  // also summarise their rows from the folder rather than the conversation.
  const { runMailRemoval } = useMailRemoval({
    row: (mail) => rows.value?.find((t: Thread) => t.thread_id === mail.thread_id),
    mailThreadRef,
    onEmptied: (mail) => goToNextThreadOrMailbox([mail.thread_id]),
    removeRow: (mail) => {
      const removed = removeThreadsFromList([mail.thread_id])
      return () => {
        if (removed.length) restoreThreadsToList(removed)
      }
    },
    afterForward: refillIfEmpty,
  })

  // Each copy snapshotted with its OWN mailboxes, so undo puts the sent copy back in Sent rather
  // than wherever the copy on screen came from.
  const mailSnapshot = (mail: Mail) =>
    mailCopies(mail).map((copy) => ({
      id: copy.id,
      mailbox_ids: copy.mailboxes.map((mb) => mb.mailbox_id),
      junk: copy.junk,
    }))
  const handleMailMove = (mail: Mail, target: string) => {
    const snapshot = mailSnapshot(mail)
    const mailboxName = mailboxes.data?.find((m) => m.id === target)?._name
    // Every copy of it, filed by the same rules as a conversation (see fileMails): Trash takes the
    // sent twin of a self-addressed mail too, while any other move leaves it in Sent.
    runMailRemoval(
      mail,
      () =>
        fileMailsSubmit({
          ids: mailCopyIds(mail),
          action: 'move',
          mailbox: target,
        }),
      __('Mail moved to {0}', [mailboxName]),
      {
        undoReq: () =>
          setMailsMailboxesSubmit({
            mails: snapshot,
          }),
        undoSuccess: __('Mail moved back'),
      },
    )
  }
  const handleMailSpam = (mail: Mail, spam: boolean) => {
    const snapshot = mailSnapshot(mail)
    // Junk only marks the mail; Not Junk accepts the sender, in the same call (see
    // handleSetSpamStatus).
    const screenForward = spam ? null : 'Accepted'
    const success = spam ? __('Mail marked as Junk') : __('Mail marked as Not Junk')
    runMailRemoval(
      mail,
      () =>
        fileMailsSubmit({
          ids: mailCopyIds(mail),
          action: spam ? 'junk' : 'not_junk',
          screen_action: screenForward,
        }),
      success,
      {
        undoReq: () =>
          setMailsMailboxesSubmit({
            mails: snapshot,
            screen_action: screenForward ? (spam ? 'Accepted' : 'Spam') : null,
          }),
        undoSuccess: __('Mail marked as {0}', [spam ? __('Not Junk') : __('Junk')]),
      },
    )
  }
  const handleMailDelete = (mail: Mail) =>
    runMailRemoval(
      mail,
      () =>
        bulkDeleteSubmit({
          names: mailCopyNames(mail),
        }),
      __('Mail deleted'),
    )
  const getOriginalState = (
    selectedThreads: string[],
    propertyName: 'seen' | 'junk' | 'flagged',
  ): SetSeenParams => {
    const statusMap: Record<string, 0 | 1> = Object.fromEntries(
      rows.value.map((thread: Thread) => [thread.thread_id, thread[propertyName]]),
    )
    const originalState: SetSeenParams = selectedThreads.reduce(
      (acc: SetSeenParams, thread_id: string) => {
        const key = statusMap[thread_id]
        if (!acc[key]) acc[key] = []
        acc[key].push(thread_id)
        return acc
      },
      {},
    )
    return originalState
  }
  // A screened thread is decided by what is done with it: moving it anywhere but Junk, or filing it
  // into a folder, accepts its sender, and the action's own Undo takes the acceptance back (see
  // useScreener). The rows are read before the action, which may drop them from the list.
  const touchedRows = (threadIds: string[]) =>
    rows.value.filter((t: Thread) => threadIds.includes(t.thread_id))

  const landedOf = (result: unknown) => (result instanceof Promise ? result : undefined)

  const handleMoveThreads = (threadIDs: Record<string, string[]>) => {
    const touched = touchedRows(Object.values(threadIDs).flat())
    const result = moveThreads(threadIDs)
    if (!(store.mailboxIds.junk in threadIDs)) screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleArchiveThreads = (threadIds: string[]) => {
    const touched = touchedRows(threadIds)
    const result = archiveThreads(threadIds)
    screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleUnarchiveThreads = (threadIds: string[]) => {
    const touched = touchedRows(threadIds)
    const result = unarchiveThreads(threadIds)
    screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleAddThreadsToMailbox = (mailboxId: string, threadIds: string[]) => {
    const touched = touchedRows(threadIds)
    const result = addThreadsToMailbox(mailboxId, threadIds)
    screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  // Junk is the one refusal: a selection holding a screened thread blocks the senders it waits on,
  // as No does in the open thread, and goes to Junk whole — the ordinary threads in it too, so one
  // Undo puts everything back where it was.
  const handleSetSpamStatus = (threadIDs: SetSeenParams) => {
    const junked = threadIDs[1]
    if (Object.keys(threadIDs).length !== 1 || !junked?.length) return setSpamStatus(threadIDs)
    const senders = screener.sendersOf(touchedRows(junked))
    if (!senders.length) return setSpamStatus(threadIDs)
    closeComposeWindowHolding(junked)
    const conversations = named(junked)
    const removed = handleSuccessAndRemoveFromList(junked, false)
    // Sent with the senders' verdict, once it has landed, so the conversations' Undo comes after it.
    const junking = () => act(conversations, 'junk')
    void screener.deny(senders, { junking }).then((done) => done || restoreThreadsToList(removed))
  }

  return {
    // Handlers
    snoozeThreads,
    unsnoozeThreads,
    handleSetSeen,
    handleSyncUnseen,
    setFlaggedByThreadIDs,
    handleMoveThreads,
    handleArchiveThreads,
    handleUnarchiveThreads,
    handleSetSpamStatus,
    handleAddThreadsToMailbox,
    handleRemoveThreadsFromMailbox,
    junkOrDeleteThreads,
    // Per-message (reading-pane) actions
    handleMailMove,
    handleMailSpam,
    handleMailDelete,
    setFlaggedSubmit,
    // Toolbar option lists
    selectedRows,
    moveToOptions,
    folderOptions,
    showMoveTo,
    showFolders,
    // Junk/Delete confirmation dialog
    showJunkOrDeleteThreads,
    junkOrDeleteThreadsOptions,
  }
}
