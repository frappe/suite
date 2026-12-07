import { useStorage } from '@vueuse/core'
import { computed, shallowRef, watch } from 'vue'
import { onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNamedRaw } from 'vue-router'

import { api, client, type InputOf } from '@/api'
import { userStore } from '@/apps/mail/stores/user'
import { useScreenSize } from '@/apps/mail/utils/composables'
import { slideRouteChange } from '@/platform/page-slide'

export type InboxCategory = 'primary' | 'updates' | 'forums' | 'promotions' | 'social'

export type InboxTabId = InboxCategory | 'all'

export interface InboxTab {
  id: InboxTabId
  label: string
  icon: string
  unread: number
}

const TAB_LOOK: Record<InboxTabId, { label: () => string; icon: string }> = {
  primary: { label: () => __('Primary'), icon: 'lucide-inbox' },
  updates: { label: () => __('Updates'), icon: 'lucide-bell' },
  forums: { label: () => __('Forums'), icon: 'lucide-messages-square' },
  promotions: { label: () => __('Promotions'), icon: 'lucide-tag' },
  social: { label: () => __('Social'), icon: 'lucide-users' },
  all: { label: () => __('All mail'), icon: 'lucide-mails' },
}

const LAST_TAB_KEY = 'mail-inbox-tab'

export const useInboxTabs = (
  scope: () => 'account' | 'unified' | false,
  listRoute: () => RouteLocationNamedRaw,
  onSwitch?: () => void,
) => {
  const route = useRoute()
  const store = userStore()
  const lastTab = useStorage<string>(LAST_TAB_KEY, '')
  const { isMobile } = useScreenSize()

  const inboxUnread = (where: 'account' | 'unified') =>
    (where === 'unified'
      ? store.unifiedFolders.data?.find((folder) => folder.slug === 'inbox')?.unread_threads
      : store.mailboxes.data?.find((mailbox) => mailbox.id === store.mailboxIds.inbox)
          ?.unread_threads) ?? 0

  const tabs = computed<InboxTab[]>(() => {
    const where = scope()
    if (!where || !store.inboxTabs.length) return []
    const counts = (where === 'unified' ? store.unifiedTabCounts.data : store.tabCounts.data) ?? []
    const tab = (id: InboxTabId, unread: number): InboxTab => ({
      id,
      label: TAB_LOOK[id].label(),
      icon: TAB_LOOK[id].icon,
      unread,
    })
    return [
      ...store.inboxTabs.map((category) =>
        tab(category, counts.find((count) => count.category === category)?.unread_threads ?? 0),
      ),
      ...(store.userResource.data?.all_mail_tab ? [tab('all', inboxUnread(where))] : []),
    ]
  })

  const active = computed<InboxTabId | undefined>(() => {
    if (!tabs.value.length) return undefined
    const named = (id: unknown) => tabs.value.find((tab) => tab.id === id)?.id
    return (
      named(route.query.category) ??
      (isMobile.value ? undefined : named(lastTab.value)) ??
      'primary'
    )
  })
  const category = computed<InboxCategory | undefined>(() =>
    active.value === 'all' ? undefined : active.value,
  )
  const known = computed(() => !scope() || !!store.userResource.data)

  const routeFor = (id: InboxTabId): RouteLocationNamedRaw => ({
    ...listRoute(),
    query: { category: id },
  })

  watch(
    active,
    (tab) => {
      if (tab) lastTab.value = tab
    },
    { immediate: true },
  )
  watch(active, (tab, previous) => {
    if (tab && previous && tab !== previous) onSwitch?.()
  })

  const router = useRouter()
  onBeforeRouteUpdate((to, from) => {
    const categoryOf = (query: typeof to.query) => String(query.category ?? 'primary')
    const [left, going] = [categoryOf(from.query), categoryOf(to.query)]
    if (!isMobile.value || to.path !== from.path || left === going) return
    return slideRouteChange(router, going === 'primary' ? 'back' : 'forward')
  })

  return { tabs, active, category, known, routeFor }
}

const CHOOSABLE: Exclude<InboxCategory, 'primary'>[] = ['updates', 'forums', 'promotions', 'social']

const pendingTabs = shallowRef<InboxCategory[] | null>(null)
const pendingNotify = shallowRef<Exclude<InboxCategory, 'primary'>[] | null>(null)

export const useTabChoice = () => {
  const store = userStore()
  const save = (input: InputOf<typeof api.mail.settings.updatePreferences>) =>
    client.mutation(api.mail.settings.updatePreferences, input)

  const offered = computed(() => !!store.userResource.data?.email_classification)
  const split = computed(() => !!store.userResource.data?.split_inbox)
  const allMail = computed(() => !!store.userResource.data?.all_mail_tab)
  const chosen = computed(() => pendingTabs.value ?? store.userResource.data?.inbox_tabs ?? [])
  const choices = computed(() =>
    CHOOSABLE.map((category) => ({
      category,
      label: TAB_LOOK[category].label(),
      icon: TAB_LOOK[category].icon,
      on: chosen.value.includes(category),
    })),
  )

  const tabsFor = (categories: InboxCategory[]): InboxCategory[] => {
    const on = CHOOSABLE.filter((category) => categories.includes(category))
    return on.length ? ['primary', ...on] : []
  }
  const saveTabs = async (categories: InboxCategory[]) => {
    const tabs = tabsFor(categories)
    pendingTabs.value = tabs
    try {
      await save({ inbox_tabs: tabs })
    } finally {
      if (pendingTabs.value === tabs) pendingTabs.value = null
    }
  }
  const setTab = (category: InboxCategory, on: boolean) =>
    saveTabs(
      choices.value
        .filter((choice) => (choice.category === category ? on : choice.on))
        .map((choice) => choice.category),
    )

  const setSplit = (on: boolean) => save({ split_inbox: on ? 1 : 0 })
  const setAllMail = (on: boolean) => save({ all_mail_tab: on ? 1 : 0 })

  return {
    offered,
    split,
    allMail,
    choices,
    tabsFor,
    setTab,
    setSplit,
    setAllMail,
  }
}

export const useTabChoiceMenu = () => {
  const { offered, split, allMail, choices, setTab, setSplit, setAllMail } = useTabChoice()
  const categoriesSwitch = computed(() => ({
    label: __('Categories'),
    icon: 'lucide-blocks',
    switch: true as const,
    switchValue: split.value,
    onClick: (on: boolean): void => void setSplit(on),
  }))
  const categorySwitches = computed(() => {
    const onCount = choices.value.filter((choice) => choice.on).length
    return choices.value.map((choice) => ({
      label: choice.label,
      icon: choice.icon,
      switch: true as const,
      switchValue: choice.on,
      disabled: choice.on && onCount === 1,
      onClick: (on: boolean) => void setTab(choice.category, on),
    }))
  })
  const tabsSubmenu = computed(() => ({
    label: __('Tabs'),
    icon: 'lucide-panel-top',
    submenu: [
      ...categorySwitches.value,
      {
        label: TAB_LOOK.all.label(),
        icon: TAB_LOOK.all.icon,
        switch: true as const,
        switchValue: allMail.value,
        disabled: false,
        onClick: (on: boolean) => void setAllMail(on),
      },
    ],
  }))
  const rows = computed(() => {
    if (!offered.value) return []
    return split.value ? [categoriesSwitch.value, tabsSubmenu.value] : [categoriesSwitch.value]
  })
  return { rows, offered, split, categoriesSwitch, categorySwitches }
}

export const tabName = (tab: InboxTabId) => TAB_LOOK[tab].label()

export const useNotificationChoice = () => {
  const store = userStore()
  const save = (input: InputOf<typeof api.mail.settings.updatePreferences>) =>
    client.mutation(api.mail.settings.updatePreferences, input)

  const classified = computed(() => !!store.userResource.data?.email_classification)
  const primary = { label: TAB_LOOK.primary.label(), icon: TAB_LOOK.primary.icon }
  const chosen = computed(
    () => pendingNotify.value ?? store.userResource.data?.notify_categories ?? [],
  )
  const choices = computed(() =>
    CHOOSABLE.map((category) => {
      const tab = store.inboxTabs.includes(category)
      return {
        category,
        label: TAB_LOOK[category].label(),
        icon: TAB_LOOK[category].icon,
        tab,
        on: !tab || chosen.value.includes(category),
      }
    }),
  )
  const screening = computed(
    () => !!store.userResource.data?.accounts.some((account) => account.enable_screening),
  )
  const unknownSenders = computed(() => !!store.userResource.data?.notify_unknown_senders)

  const setCategory = async (category: Exclude<InboxCategory, 'primary'>, on: boolean) => {
    const categories = [
      ...chosen.value.filter((chosenCategory) => chosenCategory !== category),
      ...(on ? [category] : []),
    ]
    pendingNotify.value = categories
    try {
      await save({ notify_categories: categories })
    } finally {
      if (pendingNotify.value === categories) pendingNotify.value = null
    }
  }
  const setUnknownSenders = (on: boolean) => save({ notify_unknown_senders: on ? 1 : 0 })

  return { classified, primary, choices, screening, unknownSenders, setCategory, setUnknownSenders }
}
