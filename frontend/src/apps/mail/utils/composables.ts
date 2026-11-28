import { toast } from 'frappe-ui'
import { computed, readonly, ref } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'

import { api, client } from '@/api'
import router from '@/apps/mail/router'
import type { mailSettings } from '@/apps/mail/settings'
import { userStore } from '@/apps/mail/stores/user'
import type { ComposeMailData, Identity, Thread } from '@/apps/mail/types'
import {
  INBOX_FOLDER,
  isUnifiedRoute,
  mailboxForUnifiedFolder,
  rememberUnified,
  unifiedFolderFor,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { useScreenSize } from '@/composables/useScreenSize'
import { useTheme as useSuiteTheme } from '@/composables/useTheme'
import { watchOnScreenKeyboard } from '@/platform/keyboard-insets'
import type { SettingsTabIds } from '@/platform/settings'
import { openSettings as openSuiteSettings } from '@/shell/settings/useSettingsDialog'
import { useRootStore } from '@/stores/root'

// Re-exported from the suite-wide composable so mail's many callers keep one import, and so the
// calendar reads the same ref rather than a second copy of the same window width. Imported at the
// top rather than `export ... from`, which would re-export the name without binding it here — this
// file calls it too.
export { useScreenSize }

/**
 * Split View: the reading pane sits beside the list rather than over it. One user setting, read the
 * same way by every list view and by ThreadPane itself — the two halves of the split are sized from
 * it, so they must never be able to disagree about it.
 */
export const useReadingPane = () => {
  const { userResource } = userStore()
  return computed(() => !!userResource.data?.show_reading_pane)
}

/**
 * Flipping Split View from the list toolbar. Mail layout settings writes the same field behind a
 * Save button; this one is a layout switch, so it applies on click — the local value flips first
 * and the whole split re-lays out from it, then rolls back if the write doesn't land.
 */
export const useToggleReadingPane = () => {
  const { userResource } = userStore()
  return () => {
    const user = userResource.data
    if (!user) return
    return client.mutation(api.mail.settings.updatePreferences, {
      show_reading_pane: user.show_reading_pane ? 0 : 1,
    })
  }
}

/**
 * Switching accounts stays in place wherever the view allows it — shared by the
 * sidebar's account submenu and the mobile profile sheet. Account-scoped routes
 * swap the accountId param in their own URL, except an open thread, which gives way
 * to its folder in the other account. Everything else goes through the
 * account shortcut, which the guard resolves to the new account's default mailbox.
 *
 * "All accounts" is a mode of the same switcher, and the folder carries across it
 * both ways: Sent in one account opens the merged Sent, and the merged Sent opens
 * the chosen account's Sent — its inbox when it has no such folder.
 */
export const useAccountSwitch = () => {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()

  const switchAccount = async (accountId: string) => {
    // Picking an account, anywhere, ends "All accounts".
    rememberUnified(false)
    if (isUnifiedRoute(route.name)) {
      const mailboxes =
        accountId === store.accountId
          ? store.mailboxes.data
          : await client.query(api.mail.mailboxes.list, { account: accountId }).catch(() => null)
      const mailbox = mailboxForUnifiedFolder(route.params.folder, mailboxes)
      return router.push(
        mailbox
          ? { name: 'mail-mailbox', params: { accountId, mailbox } }
          : { name: 'mail-account-shortcut', params: { accountId } },
      )
    }
    if (accountId === store.accountId) return
    // An open thread is left for its folder: thread ids are counted per account, so the same id
    // in the other account is some other conversation, or none.
    if (route.name === 'mail-mail')
      return router.push({
        name: 'mail-mailbox',
        params: { accountId, mailbox: route.params.mailbox },
      })
    return router.push(
      route.params.accountId
        ? {
            name: route.name!,
            params: {
              ...route.params,
              accountId,
            },
          }
        : {
            name: 'mail-account-shortcut',
            params: {
              accountId,
            },
          },
    )
  }

  const switchToAll = () => {
    if (isUnifiedRoute(route.name)) return
    rememberUnified(true)
    // Profile stays Profile, as it does for an account: the choice is made, and the Inbox tab
    // opens every account's Inbox from it (see MailTabBar).
    if (route.name === 'mail-profile') return
    const inMailbox = route.name === 'mail-mailbox' || route.name === 'mail-mail'
    return router.push(
      unifiedFolderRoute(
        inMailbox ? unifiedFolderFor(route.params.mailbox, store.mailboxes.data) : INBOX_FOLDER,
      ),
    )
  }

  return { switchAccount, switchToAll }
}

// The search page's address — the one place that knows it is the mailbox route with the virtual
// 'search' mailbox — for whoever sends someone there: the palette, the results header, the phone.
export const mailSearchRoute = (accountId: string, query: Record<string, string> = {}) => ({
  name: 'mail-mailbox',
  params: {
    accountId,
    mailbox: 'search',
  },
  query,
})
/**
 * Whether a route query holds a mail search. `all_accounts` is the search's scope, not a
 * condition: a route carrying only that has no search on it.
 */
export function hasMailSearchQuery(query: LocationQuery): boolean {
  return Object.keys(query).some((key) => key !== 'all_accounts')
}

export const useMobileSearch = () => {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()
  const root = useRootStore()
  const isSearchRoute = computed(
    () => route.name === 'mail-mailbox' && route.params.mailbox === 'search',
  )

  // A phone searches on the search route itself, where the field is (see PhoneSearchBar): the tab
  // only goes there. The keyboard comes up when the field is tapped, not before.
  const openSearch = () => {
    if (!isSearchRoute.value) void router.push(mailSearchRoute(store.accountId))
  }

  const hasSearchQuery = computed(() => hasMailSearchQuery(route.query))

  // The palette's open state, for the layout that hides the compose button behind it and
  // closes it when the search route is left.
  const paletteOpen = computed({
    get: () => root.paletteOpen,
    set: (open: boolean) => (root.paletteOpen = open),
  })
  return {
    hasSearchQuery,
    isSearchRoute,
    openSearch,
    paletteOpen,
  }
}

// Mobile selection mode — each list owns its selection; the bottom bar and Compose step aside for
// the selection bar while any list has one. Held per list, so one list leaving (as another comes in
// over it) doesn't turn off another's.
const selectingLists = ref(new Set<symbol>())
const isMobileSelectionActive = computed(() => selectingLists.value.size > 0)
const defaultList = Symbol('list')
export const useMobileSelection = () => {
  const setMobileSelectionActive = (active: boolean, list: symbol = defaultList) => {
    const next = new Set(selectingLists.value)
    if (active) next.add(list)
    else next.delete(list)
    selectingLists.value = next
  }
  return {
    isMobileSelectionActive,
    setMobileSelectionActive,
  }
}

let onScreenKeyboard: ReturnType<typeof watchOnScreenKeyboard> | undefined
const NO_KEYBOARD = readonly(ref(false))

/**
 * Whether the on-screen keyboard is up, for what steps aside for it, such as the phone's bottom
 * bar: under `interactive-widget=resizes-content` (index.html) the keyboard pulls anything
 * anchored to the bottom of the shell up above it. See `watchOnScreenKeyboard`.
 *
 * Mobile only: desktop has no on-screen keyboard, and the listeners aren't worth attaching.
 */
export const useKeyboardOpen = () => {
  const { isMobile } = useScreenSize()
  if (!onScreenKeyboard && isMobile.value) {
    const keyboard = watchOnScreenKeyboard()
    onScreenKeyboard = keyboard
    // A field torn down with its route never fires focusout — Chrome and Safari move focus to
    // <body> silently — so this would latch on and stay on. Compose is a page whose editor is
    // focused on mount and which closes by navigating away, i.e. exactly that shape: leaving it
    // left the bottom nav and the compose button hidden for the rest of the session.
    router.afterEach(() => requestAnimationFrame(keyboard.sync))
  }
  return onScreenKeyboard?.up ?? NO_KEYBOARD
}
const undoAction = ref<() => void>()

// The action in the slot that is the app's rather than a view's, if that is what is there. A list's
// undo puts rows back into a list that has to still be on screen, so it dies with its view; a send's
// undo is a server call, as good from the next page as from this one, and stays.
let outlivingAction: (() => void) | undefined
export const useUndo = () => {
  const setUndoAction = (action?: () => void, { outlivesView = false } = {}) => {
    undoAction.value = action
    outlivingAction = outlivesView ? action : undefined
    // Clearing the undo with no replacement toast (e.g. leaving the mailbox) leaves a lingering toast
    // whose "Undo" button is now dead — dismiss toasts. When a new action is set instead, the toast it
    // raises right after (via raiseOptimisticToast/raisePromiseToast) does the dismiss, and doing it
    // here too would dismiss the reconcile paths' in-flight loading toast — so only clear on undefined.
    if (!action) toast.dismiss()
  }

  // What a view does on the way out: its own undo goes, toast and all, so nothing can undo into a
  // list that is no longer there. An undo that outlives views is left alone, toast included.
  const dropViewUndo = () => {
    if (undoAction.value && undoAction.value === outlivingAction) return
    setUndoAction(undefined)
  }
  const undo = () => {
    if (!undoAction.value) return
    undoAction.value()
    undoAction.value = undefined
  }

  // Take one action out of the slot, and only if it is still the one there: for an undo that lapses
  // on its own — a send, once the server's hold is over. Unlike clearing, it leaves the toasts alone:
  // this action's is long gone by then, and whatever is on screen belongs to a later one.
  const retireUndoAction = (action: () => void) => {
    if (undoAction.value === action) undoAction.value = undefined
  }

  // Wrap the current undo so `step` runs first — lets a side effect (e.g. a junk-list entry) be
  // reverted on top of the primary undo without replacing it. A `step` that returns a promise is
  // waited for, so the primary undo has the last word.
  const prependUndoAction = (step: () => unknown) => {
    const prev = undoAction.value
    undoAction.value = () => {
      const done = step()
      if (done instanceof Promise) void done.finally(() => prev?.())
      else prev?.()
    }
  }
  return {
    setUndoAction,
    undo,
    prependUndoAction,
    retireUndoAction,
    dropViewUndo,
  }
}

// Shared state for the compose window. A single <SendMail> (rendered in DefaultLayout) reacts to
// this, so anything deeper in the tree — a `mailto:` link clicked inside a message, which is served
// from an iframe and can't reach it by props — can ask for a draft.
const composeRequest = ref<ComposeMailData>()
export const useComposeMail = () => ({
  composeRequest,
  requestCompose: (details: ComposeMailData) => (composeRequest.value = details),
  clearComposeRequest: () => (composeRequest.value = undefined),
})

// That composer outlives the route it was started on, which is the point of it — a draft begun in
// the inbox is still there in the screener. It also means the list it affects is no longer an
// ancestor it can hand an event to: a mail sent or a draft saved is announced here instead, and
// whichever list is on screen answers in its own terms — the mailbox resets Drafts and Sent, All
// Inboxes refreshes in place, the screener reloads its senders.
const listReloadRequest = ref(0)
// A reply saved in a conversation the reader has since left, back on a list: the row there has to
// count it, and name you among the people in it. Asked of whichever list holds that row.
const rowReloadRequest = ref<{ threadId: string }>()

// Drafts discarded from a composer and still inside their Undo window: deleted only once the toast
// has passed, so the server still lists them. A list leaves out a row made of nothing else, so a
// conversation with a reply draft keeps its row everywhere else. Drafts is the exception: a row
// there carries the mail its draft answers too, but is listed for the draft alone, so it goes once
// every draft in it is held.
const discardingDrafts = ref(new Set<string>())
// A draft whose discard was undone from a thread, as it stood in the editor: the server may be a
// keystroke behind it, so the thread reopens it from this rather than from what it reloads.
const restoredDrafts = new Map<string, ComposeMailData>()
export const useDiscardingDrafts = () => ({
  /** The drafts being held, for a view that has to redraw as one comes back. */
  heldDrafts: readonly(discardingDrafts),
  /** Undo a discard in place: the draft is let back onto the lists, as it was in the editor. */
  restoreDraft: (id: string, draft: ComposeMailData) => {
    restoredDrafts.set(id, draft)
    discardingDrafts.value = new Set([...discardingDrafts.value].filter((held) => held !== id))
  },
  /** The editor's copy of a draft just brought back, once; nothing if none is waiting. */
  takeRestoredDraft: (id: string) => {
    const draft = restoredDrafts.get(id)
    // Kept under each id the draft has had; whichever the thread found it by, the rest go too.
    for (const [key, value] of restoredDrafts) if (value === draft) restoredDrafts.delete(key)
    return draft
  },
  holdDraft: (id: string) => (discardingDrafts.value = new Set([...discardingDrafts.value, id])),
  releaseDraft: (id: string) =>
    (discardingDrafts.value = new Set([...discardingDrafts.value].filter((held) => held !== id))),
  /**
   * Whether the row goes while its drafts are held: in Drafts once every draft in it is, elsewhere
   * once it holds nothing else.
   */
  isDiscarding: (row: Pick<Thread, 'draft_ids' | 'message_count'>, { inDrafts = false } = {}) =>
    !!row.draft_ids.length &&
    row.draft_ids.every((id) => discardingDrafts.value.has(id)) &&
    (inDrafts || row.draft_ids.length === row.message_count),
  /**
   * The row as it reads with its held drafts gone. A conversation keeps its row outside Drafts, but
   * one led by the discarded draft took its Draft tag, preview and sender from it — those now come
   * from the message before, which the row names (see before_draft).
   */
  withoutHeldDrafts: <T extends Thread>(row: T): T => {
    const held = row.draft_ids.filter((id) => discardingDrafts.value.has(id))
    if (!held.length || held.length === row.message_count) return row
    const kept = {
      ...row,
      draft_ids: row.draft_ids.filter((id) => !held.includes(id)),
      message_count: row.message_count - held.length,
    }
    // Led by the newest draft, the row read off it.
    const led = !!row.draft && held.includes(row.draft_ids.at(-1) ?? '')
    if (!led || !row.before_draft) return kept
    return { ...kept, ...row.before_draft, draft: 0 }
  },
  /** Whether this one message is a draft waiting out its discard's Undo. */
  isHeld: (id: string) => discardingDrafts.value.has(id),
})
export const useListReload = () => ({
  listReloadRequest,
  requestListReload: () => listReloadRequest.value++,
  rowReloadRequest,
  requestRowReload: (threadId: string) => (rowReloadRequest.value = { threadId }),
})

// The account's own addresses, lowercased — what a thread's senders are matched against to decide
// which of them the row calls "me" (see utils/participants). Identities are per account, so a row
// merged in from another account (All Inboxes, cross-account search) is resolved against the active
// one: the cast it names is right either way, and only the "me" would go by its own name instead.
export const useOwnEmails = () => {
  const { identities } = userStore()
  return computed(
    () => new Set((identities.data ?? []).map((i: Identity) => i.email.toLowerCase())),
  )
}
// Navigate to the search results scoped to a sender — Gmail's "Filter messages like this". Lands on the
// filtered view (mailbox 'search') with a "From" chip the user can refine further. Shared by the message
// more-actions menu and the clickable sender address in a thread.
export const useFilterBySender = () => {
  const router = useRouter()
  // Read store.accountId live rather than destructuring, so it reflects account switches.
  const store = userStore()
  const filterBySender = (email: string) => {
    if (!email) return
    router.push({
      name: 'mail-mailbox',
      params: {
        accountId: store.accountId,
        mailbox: 'search',
      },
      query: {
        from: email,
      },
    })
  }
  return {
    filterBySender,
  }
}

/** A Mail tab in the Suite Settings list, for example `'mail.inbox'`. */
export type MailSettingsTabId = (typeof mailSettings.tabs)[number]['id']

// Every Mail entry point opens the Suite Settings dialog on a Mail tab, or on one section of it:
// Mail's one import of the shell's Settings [T018]
export const useSettings = () => ({
  openSettings: <Tab extends MailSettingsTabId>(tab: Tab, section?: SettingsTabIds[Tab] & string) =>
    openSuiteSettings(tab, section),
})
const showShortcuts = ref(false)
export const useShortcuts = () => ({
  showShortcuts,
  openShortcuts: () => (showShortcuts.value = true),
})
export const useTheme = () => useSuiteTheme()
