import { toast } from 'frappe-ui'
import { computed, readonly, ref } from 'vue'
import { useRoute, useRouter, type LocationQuery } from 'vue-router'

import { api, client } from '@/api'
import router from '@/apps/mail/router'
import type { mailSettings } from '@/apps/mail/settings'
import { userStore } from '@/apps/mail/stores/user'
import type { ComposeMailData, Identity, Thread } from '@/apps/mail/types'
import { injectAccountScope, pageAccountScope } from '@/apps/mail/utils/accountScope'
import {
  INBOX_FOLDER,
  isInAllAccounts,
  isUnifiedRoute,
  mailboxForUnifiedFolder,
  rememberUnified,
  unifiedFolderFor,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { useScreenSize } from '@/composables/useScreenSize'
import { useTheme as useSuiteTheme } from '@/composables/useTheme'
import { useOnScreenKeyboard } from '@/platform/keyboard-insets'
import type { SearchWayOut } from '@/platform/search-results'
import type { SettingsTabIds } from '@/platform/settings'
import { translate as __ } from '@/platform/translation'
import { openSettings as openSuiteSettings } from '@/shell/settings/useSettingsDialog'
import { useRootStore } from '@/stores/root'

export { useScreenSize }

export const useReadingPane = () => {
  const { userResource } = userStore()
  return computed(() => !!userResource.data?.show_reading_pane)
}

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

export const useAccountSwitch = () => {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()

  const switchAccount = async (accountId: string) => {
    const fromAll = isInAllAccounts(route)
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
    if (accountId === store.accountId && !fromAll) return
    if (route.params.mailbox === 'search')
      return router.push({ name: 'mail-account-shortcut', params: { accountId } })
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
    if (isInAllAccounts(route)) return
    rememberUnified(true)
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

export const mailSearchRoute = (accountId: string, query: Record<string, string> = {}) => ({
  name: 'mail-mailbox',
  params: {
    accountId,
    mailbox: 'search',
  },
  query,
})
const SEARCH_SCOPE_KEYS = ['all_accounts', 'junk_and_trash']

/** @returns Whether a search started from this route covers every account: it does from All Inboxes, and from a search that already does. */
export const searchesEveryAccountFrom = (route: {
  name?: unknown
  params: Record<string, unknown>
  query: LocationQuery
}) =>
  isUnifiedRoute(route.name) ||
  (route.params.mailbox === 'search' && route.query.all_accounts != null)

/** @returns Whether a Mail search route query key is a filter: neither the searched text nor a scope such as `all_accounts`. */
export const isSearchFilterKey = (key: string) => key !== 'text' && !SEARCH_SCOPE_KEYS.includes(key)

export interface LeftOutMail {
  count: number
  junk: boolean
  trash: boolean
}

/**
 * @param leftOut Mail a search left out for being only in Junk or Trash, and which of the two hold it.
 * @param alone Whether the search found nothing else, which drops the "more".
 * @returns The way to bring that mail in, or take it back out, naming only the folders that hold it: "Show 5 more in Trash".
 */
export function junkAndTrashLabel(leftOut: LeftOutMail, shown = false, alone = false): string {
  const folders =
    leftOut.junk && leftOut.trash ? __('Junk and Trash') : leftOut.junk ? __('Junk') : __('Trash')
  const count = String(leftOut.count)
  if (shown) return __('Hide {0} in {1}', [count, folders])
  return alone
    ? __('Show {0} in {1}', [count, folders])
    : __('Show {0} more in {1}', [count, folders])
}

export function hasMailSearchQuery(query: LocationQuery): boolean {
  return Object.keys(query).some((key) => !SEARCH_SCOPE_KEYS.includes(key))
}

export function searchedOnlyAccount(
  allAccounts: boolean,
  accountId = userStore().accountId,
): string | undefined {
  const store = userStore()
  const accounts = store.userResource.data?.accounts ?? []
  if (allAccounts || accounts.length < 2) return undefined
  return accounts.find((account) => account.id === accountId)?._name ?? undefined
}

export function mailSearchEmptyState(search: {
  text: string
  filtered: boolean
  account?: string
  junkAndTrash?: LeftOutMail | null
  removeFilters: () => void
  searchAllAccounts: () => void
  showJunkAndTrash?: () => void
}) {
  const { text, filtered, account, junkAndTrash, showJunkAndTrash } = search
  return {
    title: !text
      ? __('No mail matches these filters')
      : filtered
        ? __('No mail matches “{0}” with these filters', [text])
        : __('No mail matches “{0}”', [text]),
    description: account ? __('Searched only {0}.', [account]) : undefined,
    waysOut: [
      ...(junkAndTrash?.count && showJunkAndTrash
        ? [{ label: junkAndTrashLabel(junkAndTrash, false, true), onClick: showJunkAndTrash }]
        : []),
      ...(filtered ? [{ label: __('Remove filters'), onClick: search.removeFilters }] : []),
      ...(account ? [{ label: __('Search all accounts'), onClick: search.searchAllAccounts }] : []),
    ] satisfies SearchWayOut[],
  }
}

export const useMobileSearch = () => {
  const route = useRoute()
  const router = useRouter()
  const store = userStore()
  const root = useRootStore()
  const isSearchRoute = computed(
    () => route.name === 'mail-mailbox' && route.params.mailbox === 'search',
  )

  const openSearch = () => {
    if (isSearchRoute.value) return
    const scope = searchesEveryAccountFrom(route) ? { all_accounts: '1' } : undefined
    void router.push(mailSearchRoute(store.accountId, scope))
  }

  const hasSearchQuery = computed(() => hasMailSearchQuery(route.query))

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

let syncingKeyboard = false
const NO_KEYBOARD = readonly(ref(false))

export const useKeyboardOpen = () => {
  const { isMobile } = useScreenSize()
  if (!isMobile.value) return NO_KEYBOARD
  const keyboard = useOnScreenKeyboard()
  if (!syncingKeyboard) {
    syncingKeyboard = true
    router.afterEach(() => requestAnimationFrame(keyboard.sync))
  }
  return keyboard.up
}
const undoAction = ref<() => void>()

let outlivingAction: (() => void) | undefined
export const useUndo = () => {
  const setUndoAction = (action?: () => void, { outlivesView = false } = {}) => {
    undoAction.value = action
    outlivingAction = outlivesView ? action : undefined
    if (!action) toast.dismiss()
  }

  const dropViewUndo = () => {
    if (undoAction.value && undoAction.value === outlivingAction) return
    setUndoAction(undefined)
  }
  const undo = () => {
    if (!undoAction.value) return
    undoAction.value()
    undoAction.value = undefined
  }

  const retireUndoAction = (action: () => void) => {
    if (undoAction.value === action) undoAction.value = undefined
  }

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

const composeRequest = ref<ComposeMailData>()
export const useComposeMail = () => ({
  composeRequest,
  requestCompose: (details: ComposeMailData) => (composeRequest.value = details),
  clearComposeRequest: () => (composeRequest.value = undefined),
})

const listReloadRequest = ref(0)
const rowReloadRequest = ref<{ threadId: string }>()

const discardingDrafts = ref(new Set<string>())
const restoredDrafts = new Map<string, ComposeMailData>()
export const useDiscardingDrafts = () => ({
  heldDrafts: readonly(discardingDrafts),
  restoreDraft: (id: string, draft: ComposeMailData) => {
    restoredDrafts.set(id, draft)
    discardingDrafts.value = new Set([...discardingDrafts.value].filter((held) => held !== id))
  },
  takeRestoredDraft: (id: string) => {
    const draft = restoredDrafts.get(id)
    for (const [key, value] of restoredDrafts) if (value === draft) restoredDrafts.delete(key)
    return draft
  },
  holdDraft: (id: string) => (discardingDrafts.value = new Set([...discardingDrafts.value, id])),
  releaseDraft: (id: string) =>
    (discardingDrafts.value = new Set([...discardingDrafts.value].filter((held) => held !== id))),
  isDiscarding: (row: Pick<Thread, 'draft_ids' | 'message_count'>, { inDrafts = false } = {}) =>
    !!row.draft_ids.length &&
    row.draft_ids.every((id) => discardingDrafts.value.has(id)) &&
    (inDrafts || row.draft_ids.length === row.message_count),
  withoutHeldDrafts: <T extends Thread>(row: T): T => {
    const held = row.draft_ids.filter((id) => discardingDrafts.value.has(id))
    if (!held.length || held.length === row.message_count) return row
    const kept = {
      ...row,
      draft_ids: row.draft_ids.filter((id) => !held.includes(id)),
      message_count: row.message_count - held.length,
    }
    const led = !!row.draft && held.includes(row.draft_ids.at(-1) ?? '')
    if (!led || !row.before_draft) return kept
    return { ...kept, ...row.before_draft, draft: 0 }
  },
  isHeld: (id: string) => discardingDrafts.value.has(id),
})
export const useListReload = () => ({
  listReloadRequest,
  requestListReload: () => listReloadRequest.value++,
  rowReloadRequest,
  requestRowReload: (threadId: string) => (rowReloadRequest.value = { threadId }),
})

export const useOwnEmails = () => {
  const store = userStore()
  const scope = pageAccountScope()
  return computed(() => {
    const identities = scope?.identities.value ?? store.identities
    return new Set((identities.data ?? []).map((i: Identity) => i.email.toLowerCase()))
  })
}
export const useFilterBySender = () => {
  const router = useRouter()
  const { accountId } = injectAccountScope()
  const filterBySender = (email: string) => {
    if (!email) return
    router.push({
      name: 'mail-mailbox',
      params: {
        accountId: accountId.value,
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

export type MailSettingsTabId = (typeof mailSettings.tabs)[number]['id']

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
