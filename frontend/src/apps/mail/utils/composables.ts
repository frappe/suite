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
export function hasMailSearchQuery(query: LocationQuery): boolean {
  return Object.keys(query).some((key) => key !== 'all_accounts')
}

/** The one account a search looked in, named only when there are others it could have. */
export function searchedOnlyAccount(allAccounts: boolean): string | undefined {
  const store = userStore()
  const accounts = store.userResource.data?.accounts ?? []
  if (allAccounts || accounts.length < 2) return undefined
  return accounts.find((account) => account.id === store.accountId)?._name ?? undefined
}

/**
 * What a mail search that found nothing says, and the ways on from it: each offered only when it
 * could change the answer.
 */
export function mailSearchEmptyState(search: {
  text: string
  filtered: boolean
  /** See searchedOnlyAccount. */
  account?: string
  removeFilters: () => void
  searchAllAccounts: () => void
}) {
  const { text, filtered, account } = search
  return {
    title: !text
      ? __('No mail matches these filters')
      : filtered
        ? __('No mail matches “{0}” with these filters', [text])
        : __('No mail matches “{0}”', [text]),
    description: account ? __('Searched only {0}.', [account]) : undefined,
    waysOut: [
      ...(filtered
        ? [{ label: __('Remove filters'), icon: 'lucide-filter-x', onClick: search.removeFilters }]
        : []),
      ...(account
        ? [
            {
              label: __('Search all accounts'),
              icon: 'lucide-inbox',
              onClick: search.searchAllAccounts,
            },
          ]
        : []),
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
    if (!isSearchRoute.value) void router.push(mailSearchRoute(store.accountId))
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
  isDiscarding: (
    row: { messages?: { id: string; draft?: number | boolean }[] },
    { inDrafts = false } = {},
  ) => {
    const counted = inDrafts ? row.messages?.filter((m) => m.draft) : row.messages
    return !!counted?.length && counted.every((m) => discardingDrafts.value.has(m.id))
  },
  withoutHeldDrafts: <T extends Thread>(row: T): T => {
    const kept = row.messages.filter((m) => !discardingDrafts.value.has(m.id))
    if (kept.length === row.messages.length || !kept.length) return row
    const latest = kept.at(-1)!
    if (!discardingDrafts.value.has(row.messages.at(-1)!.id)) return { ...row, messages: kept }
    return {
      ...row,
      messages: kept,
      draft: latest.draft,
      preview: latest.preview,
      from_name: latest.from_name,
      from_email: latest.from_email,
      recipients: latest.recipients,
    }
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
  const { identities } = userStore()
  return computed(
    () => new Set((identities.data ?? []).map((i: Identity) => i.email.toLowerCase())),
  )
}
export const useFilterBySender = () => {
  const router = useRouter()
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
