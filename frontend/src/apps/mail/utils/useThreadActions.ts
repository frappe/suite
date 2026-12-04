import { Checkbox } from 'frappe-ui'
import { Icon } from 'frappe-ui/experimental'
import { computed, h, ref, type ComputedRef, type Ref } from 'vue'
import { useRouter } from 'vue-router'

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
  actLong,
  actOnConversations,
  isLong,
  undoActed,
  type Acted,
  type ConversationAction,
} from '@/apps/mail/utils/conversationActs'
import { folderTicks } from '@/apps/mail/utils/folderTicks'
import { canMoveToMailbox, commonMailboxIds } from '@/apps/mail/utils/mailboxTargets'
import { mailCopies, mailCopyIds, mailCopyNames } from '@/apps/mail/utils/mailCopies'
import { isReceived } from '@/apps/mail/utils/receivedMail'
import { snoozedMessage } from '@/apps/mail/utils/snoozeTimes'
import { closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'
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

export const folderIcon = (
  mailbox: Parameters<typeof getIcon>[0] & { color?: keyof typeof FOLDER_ICON_COLOR_MAP | null },
) =>
  h(Icon, {
    name: getIcon(mailbox),
    class: mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined,
  })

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
  resetThreads: (reloadMailboxes?: boolean, mailboxRoles?: MailboxRole[]) => void
  syncAfterAction: () => void
  removeThreadsFromList: (threadIds: string[]) => Thread[]
  restoreThreadsToList: (threads: Thread[], inverted?: Promise<unknown>) => void
  refillIfEmpty: () => void
  goToMailbox: () => void
  goToNextThreadOrMailbox: (excludedThreads?: string[], listed?: string[]) => void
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
  const router = useRouter()
  const { mailboxes } = store
  const { setUndoAction, retireUndoAction, undo } = useUndo()
  const { holdDraft, releaseDraft } = useDiscardingDrafts()
  const screener = useScreener()

  const selectedRows = computed<Thread[]>(() =>
    (rows.value ?? []).filter((t: Thread) => selections.value.includes(t.thread_id)),
  )

  const rowsOf = (threadIds: string[]) =>
    (rows.value ?? []).filter((t: Thread) => threadIds.includes(t.thread_id))

  const messagesIn = new WeakMap<object, number>()
  const named = (threadIds: string[]) => {
    const listed = rowsOf(threadIds)
    const unlisted = threadIds.flatMap((thread_id) =>
      listed.some((t) => t.thread_id === thread_id) ? [] : [{ thread_id }],
    )
    const conversations = {
      account: store.accountId,
      view: mailbox.value,
      ...actingOn(mailbox.value, [...listed, ...unlisted]),
    }
    // Counted now: an action may leave the conversation, and so the list, before it is sent.
    messagesIn.set(
      conversations,
      listed.reduce((sum, row) => sum + row.message_count, 0),
    )
    return conversations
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
  ) => actOnConversations({ ...conversations, action, ...options }, messagesIn.get(conversations))

  // Acts on long conversations without changing the page first (see actLong); undefined when
  // they aren't long, for the caller to act as it does.
  const actLongly = (
    threadIds: string[],
    action: ConversationAction,
    options: Omit<Parameters<typeof act>[2], 'leaves'>,
    told: { done: string; undone?: string } | null,
  ) => {
    const conversations = named(threadIds)
    const messages = messagesIn.get(conversations) ?? 0
    if (!isLong(action, mailbox.value, messages)) return undefined
    setUndoAction(undefined)
    return actLong({ ...conversations, action, ...options }, messages, told, (end, reread) => {
      mailboxes.refetch().catch(() => {})
      // Done, the open conversation moves on, as a short action's does, once it has left the list.
      const open = threadID.value
      if (end !== 'done' || !open || !threadIds.includes(open)) return
      const listed = (rows.value ?? []).map((t: Thread) => t.thread_id)
      void reread.then(() => {
        if (threadID.value !== open || rows.value?.some((t: Thread) => t.thread_id === open)) return
        goToNextThreadOrMailbox(threadIds, listed)
      })
    })
  }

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

  const fileMails = useMutation(api.mail.messages.file)
  const fileMailsSubmit = (input: Omit<InputOf<typeof api.mail.messages.file>, 'account'>) => {
    const account = store.accountId
    return afterUndoing(() => fileMails.run({ account, ...input }))
  }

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
  const showMoveTo = computed(
    () =>
      !!selections.value.length &&
      mailbox.value !== store.mailboxIds.drafts &&
      !!moveToOptions.value?.length,
  )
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
    const long = actLongly(
      threadIds,
      'add_to_folder',
      { mailbox: mailboxId },
      {
        done: __('Added to {0}', [mailboxName]),
        undone: __('Removed from {0}', [mailboxName]),
      },
    )
    if (long) return long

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
    const touched = rowsOf(threadIds)
      .filter((t) => t.folder_ids.includes(mailboxId))
      .map((t) => t.thread_id)
    if (!touched.length) return
    const folderName = mailboxes.data?.find((m) => m.id === mailboxId)?._name ?? ''
    if (
      actLongly(
        touched,
        'remove_from_folder',
        { mailbox: mailboxId },
        {
          done: __('Removed from {0}', [folderName]),
          undone: __('Added back to {0}', [folderName]),
        },
      )
    )
      return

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
    applyRemove()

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

  const isDraftsList = computed(() => mailbox.value === store.mailboxIds.drafts)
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

  const handleSuccessAndRemoveFromList = (
    thread_ids: string[] | SetSeenParams,
    excludeCommonMailboxes: boolean = true,
  ): Thread[] => {
    if (excludeCommonMailboxes && ['search', 'starred'].includes(mailbox.value)) {
      resetThreads()
      return []
    }
    if (!Array.isArray(thread_ids)) thread_ids = Object.values(thread_ids).flat()
    if (threadID.value && thread_ids.includes(threadID.value)) goToNextThreadOrMailbox(thread_ids)
    const removed = removeThreadsFromList(thread_ids)
    syncAfterAction()
    return removed
  }
  const handleSetSeen = (threadIDs: SetSeenParams, silent = false, mailIds?: string[]) => {
    const seen = Object.keys(threadIDs)[0] === '1'
    const selectedThreads = Object.values(threadIDs).flat()
    if (seen) closeThreadNotifications(router, store.accountId, selectedThreads)
    if (
      !mailIds &&
      selectedThreads.every(
        (thread_id) =>
          rows.value?.find((t: Thread) => t.thread_id === thread_id)?.seen === (seen ? 1 : 0),
      )
    )
      return

    if (!mailIds) {
      const markedAs = seen ? __('read') : __('unread')
      const long = actLongly(
        selectedThreads,
        seen ? 'read' : 'unread',
        {},
        silent ? null : { done: __('Marked as {0}', [markedAs]), undone: __('Changes undone') },
      )
      if (long) return void long
    }
    const conversations = named(selectedThreads)
    const seenSnapshot = rowsOf(selectedThreads).map((t: Thread) => ({ thread: t, prev: t.seen }))
    seenSnapshot.forEach(({ thread }) => (thread.seen = seen ? 1 : 0))
    const rollback = () => seenSnapshot.forEach(({ thread, prev }) => (thread.seen = prev))
    if (!seen && threadID.value && selectedThreads.includes(threadID.value)) goToMailbox()

    const forward = () =>
      mailIds
        ? setSeenSubmit({ ids: mailIds, seen })
        : act(conversations, seen ? 'read' : 'unread').then(() => {
            mailboxes.refetch().catch(() => {})
          })

    if (silent) return void forward().catch(() => rollback())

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

  const handleSyncUnseen = (ids: string[]) =>
    rows.value?.forEach((thread: Thread) => {
      if (thread.thread_id === threadID.value || ids.includes(thread.id)) thread.seen = 0
    })
  const setFlaggedByThreadIDs = (threadIDs: string[], flagged: boolean) => {
    setUndoAction(undefined)
    const touched = rowsOf(threadIDs)
    const forward = act(named(threadIDs), flagged ? 'star' : 'unstar')
    forward.catch(() => {})
    if (flagged)
      screener.acceptWithUndo(touched, () => void forward.then(undoActed).catch(() => {}))
  }

  const moveThreads = (threadIDs: Record<string, string[]>) => {
    const selectedThreads = Object.values(threadIDs).flat()
    if (!selectedThreads.length) return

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
    const [onlyTarget, ...otherTargets] = Object.keys(threadIDs)
    if (!otherTargets.length) {
      const name = mailboxes.data?.find((m) => m.id === onlyTarget)?._name ?? ''
      const long = actLongly(
        selectedThreads,
        'move',
        { mailbox: onlyTarget },
        {
          done: __('Moved to {0}', [name]),
          undone: __('Moved back'),
        },
      )
      if (long) return long
    }
    closeComposeWindowHolding(selectedThreads)
    const movesAll = (t: string) => [store.mailboxIds.junk, store.mailboxIds.trash].includes(t)

    const keptInList =
      (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') &&
      Object.keys(threadIDs).every((t) => !movesAll(t))
    const reconcileView = !keptInList && mailbox.value === 'search'
    const leaves = keptInList || reconcileView ? null : mailbox.value
    const moves = Object.entries(threadIDs).map(([target, tids]) => {
      const conversations = named(tids)
      return () => act(conversations, 'move', { mailbox: target, leaves })
    })
    const send = () => actAll(moves)
    const undoAll = (acted: Acted[]) => Promise.all(acted.map(undoActed))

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

    setUndoAction(undefined)
    if (!keptInList && !reconcileView) {
      let undone = false
      const forwardPromise = send().then(
        (acted) => {
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
          return acted
        },
        (error) => {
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
          raiseOptimisticToast(restore, { onAnswer: movedBack })
        }),
      )
      raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
      return forwardPromise.then(
        () => true,
        () => false,
      )
    }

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

  const actAll = async (sends: (() => Promise<Acted>)[]) => {
    const settled = await Promise.allSettled(sends.map((send) => send()))
    const acted = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
    const refused = settled.find((result) => result.status === 'rejected')
    if (!refused) return acted
    await Promise.all(acted.map(undoActed)).catch(() => {})
    throw refused.reason
  }

  const fileInPlace = (
    action: 'archive' | 'unarchive' | 'snooze' | 'unsnooze',
    threadIds: string[],
    leaves: boolean,
    told: ToastTiming<{ left_inbox: boolean }>,
    until?: string,
  ) => {
    if (!threadIds.length) return
    const long = actLongly(
      threadIds,
      action,
      { until },
      {
        // Only an archive outside the Inbox says what it did from the answer.
        done:
          'onClick' in told
            ? told.onClick
            : typeof told.onAnswer === 'string'
              ? told.onAnswer
              : __('Conversation archived'),
        undone: __('Moved back'),
      },
    )
    if (long) return long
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
        if (!leaves) syncAfterAction()
        return acted
      },
      (error) => {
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
          const movedBack =
            threadIds.length > 1 ? __('Conversations moved back') : __('Conversation moved back')
          raiseOptimisticToast(inverted, leaves ? { onClick: movedBack } : { onAnswer: movedBack })
        },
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

  const unarchiveThreads = (threadIds: string[]) =>
    fileInPlace('unarchive', threadIds, mailbox.value === store.mailboxIds.archive, {
      onClick:
        threadIds.length > 1 ? __('Conversations unarchived') : __('Conversation unarchived'),
    })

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

    const screenForward = spam ? null : 'Accepted'
    const long = actLongly(
      selectedThreads,
      spam ? 'junk' : 'not_junk',
      { screen_action: screenForward },
      {
        done: __('Marked as {0}', [spam ? __('Junk') : __('Not Junk')]),
        undone: __('Marked as {0}', [spam ? __('Not Junk') : __('Junk')]),
      },
    )
    if (long) return long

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

    let removedThreads: Thread[] = []
    if (!reconcileView) removedThreads = handleSuccessAndRemoveFromList(threadIDs, false)
    const restored =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Not Junk') : __('Junk')])
        : __('Conversations marked as {0}', [spam ? __('Not Junk') : __('Junk')])
    const success =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Junk') : __('Not Junk')])
        : __('Conversations marked as {0}', [spam ? __('Junk') : __('Not Junk')])

    setUndoAction(undefined)
    if (!reconcileView) {
      let undone = false
      const forwardPromise = forward().then(
        (acted) => {
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
          return acted
        },
        (error) => {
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

    const action = async () => {
      const acted = await forward()
      let unjunkPane = () => {}
      if (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') {
        resetThreads()
        if (spam && threadID.value && selectedThreads.includes(threadID.value)) {
          const rollbacks = (mailThreadRef.value?.conversationMessages(threadID.value) ?? [])
            .filter((m) => isReceived(m, store.mailboxIds.sent))
            .map((m) => mailThreadRef.value?.removeMailFromView(m.id).rollback)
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
    const deleted =
      thread_ids.length === 1 ? __('Conversation deleted') : __('Conversations deleted')
    if (actLongly(thread_ids, 'delete', {}, { done: deleted })) return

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

  const discardDrafts = (thread_ids: string[]) => {
    if (!thread_ids?.length) return
    closeComposeWindowHolding(thread_ids)
    const removed = handleSuccessAndRemoveFromList(thread_ids, false)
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

  const mailSnapshot = (mail: Mail) =>
    mailCopies(mail).map((copy) => ({
      id: copy.id,
      mailbox_ids: copy.mailboxes.map((mb) => mb.mailbox_id),
      junk: copy.junk,
    }))
  const handleMailMove = (mail: Mail, target: string) => {
    const snapshot = mailSnapshot(mail)
    const mailboxName = mailboxes.data?.find((m) => m.id === target)?._name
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

  const handleSetSpamStatus = (threadIDs: SetSeenParams) => {
    const junked = threadIDs[1]
    if (Object.keys(threadIDs).length !== 1 || !junked?.length) return setSpamStatus(threadIDs)
    const senders = screener.sendersOf(touchedRows(junked))
    if (!senders.length) return setSpamStatus(threadIDs)
    closeComposeWindowHolding(junked)
    const conversations = named(junked)
    const removed = handleSuccessAndRemoveFromList(junked, false)
    const junking = () => act(conversations, 'junk')
    void screener.deny(senders, { junking }).then((done) => done || restoreThreadsToList(removed))
  }

  return {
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
    handleMailMove,
    handleMailSpam,
    handleMailDelete,
    setFlaggedSubmit,
    selectedRows,
    moveToOptions,
    folderOptions,
    showMoveTo,
    showFolders,
    showJunkOrDeleteThreads,
    junkOrDeleteThreadsOptions,
  }
}
