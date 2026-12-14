<template>
  <AreaSidebar area="mail" :title="__('Mail')" :sheet-title="false" steady-sheet>
    <AccountSwitcher
      v-if="!isMobile"
      :accounts="user.data?.accounts"
      :active-id="store.accountId"
      :label="subtitle || __('Account')"
      :all="allAccounts"
      :unread="unifiedInbox?.unread_by_account"
      :fixed="!!route.meta.isDashboard"
      @select="switchAccount"
    />
    <div
      v-for="(section, index) in sidebarItems"
      :key="section.key ?? section.label"
      class="relative"
      :class="isMobile && index === 0 ? 'mt-0' : 'mt-4'"
    >
      <Tooltip v-if="sectionAction(section)" :text="sectionAction(section)!.label">
        <button
          type="button"
          class="touch-target text-ink-gray-5 hover:text-ink-gray-8 absolute right-2 top-1.5 z-10 flex size-4 items-center justify-center [@media(pointer:coarse)]:after:!h-7"
          :aria-label="sectionAction(section)!.label"
          @click="sectionAction(section)!.onClick()"
        >
          <span class="lucide-plus size-3.5" aria-hidden="true" />
        </button>
      </Tooltip>
      <SidebarSection
        :label="section.label"
        :collapsible="section.collapsible"
        :collapsed="isSectionCollapsed(section)"
        class="isolate !mt-0"
        @update:collapsed="(collapsed) => setSectionCollapsed(section.key, collapsed)"
      >
        <SidebarItem
          v-for="item in section.items"
          :key="item.label"
          :label="item.label"
          :icon="item.icon"
          :route="item.to"
          :class="
            threadDrag.overMailbox.value === item.mailboxId &&
            'ring-2 ring-outline-gray-3 ring-inset'
          "
          :active="item.activeFor?.includes(activeKey)"
          :on-click="item.onClick"
          class="group has-[>:is(a,button):focus-visible]:focus-ring [&>:is(a,button):focus-visible]:!outline-none touch-target-row"
          @dragover="onFolderDragOver($event, item)"
          @dragleave="onFolderDragLeave(item)"
          @drop="onFolderDrop($event, item)"
        >
          <template #suffix>
            <div v-if="!isMoreToggle(item)" class="flex items-center">
              <Dropdown v-if="item.menuOptions && !isMobile" :options="item.menuOptions">
                <Button
                  variant="ghost"
                  class="touch-target [&:not([data-state=open])]:!bg-transparent data-[state=open]:!bg-surface-gray-3 [@media(pointer:coarse)]:after:!h-7"
                  :aria-label="__('{0} options', [item.label])"
                  @click.stop
                >
                  <template #icon>
                    <Ellipsis
                      class="text-ink-gray-6 invisible h-4 w-4 group-hover:visible group-has-[button:focus-visible]:visible group-has-[button[data-state=open]]:visible [@media(hover:none)]:visible"
                    />
                  </template>
                </Button>
              </Dropdown>
              <span
                class="text-ink-gray-4 mr-2 text-sm"
                :class="{
                  'group-hover:hidden group-has-[button:focus-visible]:hidden group-has-[button[data-state=open]]:hidden':
                    item.menuOptions && !isMobile,
                }"
              >
                {{ item.suffix }}
              </span>
            </div>
          </template>
        </SidebarItem>
      </SidebarSection>
    </div>

    <AreaSidebarFooter v-if="showWidgets">
      <QuotaBar :is-collapsed="false" />
    </AreaSidebarFooter>
  </AreaSidebar>

  <FolderModal v-model="showFolderModal" :mailbox="selectedMailbox" />
  <DeleteFolderModal v-model="showDeleteMailbox" :mailbox="selectedMailbox" />
</template>

<script setup lang="ts">
import { useIntervalFn, useStorage } from '@vueuse/core'
import ArrowLeft from '~icons/lucide/arrow-left'
import CalendarClock from '~icons/lucide/calendar-clock'
import ChevronDown from '~icons/lucide/chevron-down'
import ChevronUp from '~icons/lucide/chevron-up'
import ContactRound from '~icons/lucide/contact-round'
import Ellipsis from '~icons/lucide/ellipsis'
import Globe from '~icons/lucide/globe'
import House from '~icons/lucide/house'
import Lock from '~icons/lucide/lock'
import Megaphone from '~icons/lucide/megaphone'
import Plus from '~icons/lucide/plus'
import Settings from '~icons/lucide/settings'
import ShieldCheck from '~icons/lucide/shield-check'
import Star from '~icons/lucide/star'
import Trash2 from '~icons/lucide/trash-2'
import Users from '~icons/lucide/users'
import UsersRound from '~icons/lucide/users-round'
import { Button, Dropdown, SidebarItem, SidebarSection, Tooltip } from 'frappe-ui'
import { Icon } from 'frappe-ui/experimental'
import { computed, h, ref, watch, type Component, type VNode } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'

import { api, useQuery } from '@/api'
import DeleteFolderModal from '@/apps/mail/components/Modals/DeleteFolderModal.vue'
import FolderModal from '@/apps/mail/components/Modals/FolderModal.vue'
import QuotaBar from '@/apps/mail/components/QuotaBar.vue'
import { useThreadDrag } from '@/apps/mail/composables/useThreadDrag'
import { FOLDER_ICON_COLOR_MAP } from '@/apps/mail/constants'
import {
  isHiddenFolder,
  SECONDARY_MAILBOX_ROLES,
  userStore,
  withStarred,
} from '@/apps/mail/stores/user'
import type { MailboxData, UnifiedFolder } from '@/apps/mail/types'
import { getIcon, getMailboxName } from '@/apps/mail/utils'
import { useAccountSwitch, useScreenSize } from '@/apps/mail/utils/composables'
import { canMoveToMailbox } from '@/apps/mail/utils/mailboxTargets'
import {
  groupUnifiedFolders,
  isUnifiedRoute,
  mailboxIdForParam,
  mailboxParam,
  STARRED_FOLDER,
  unifiedFolderIcon,
  unifiedFolderRoute,
} from '@/apps/mail/utils/unifiedFolders'
import { AccountSwitcher, AreaSidebar, AreaSidebarFooter } from '@/platform/area-sidebar'

const route = useRoute()
const router = useRouter()
const { isMobile } = useScreenSize()
const { switchAccount, switchToAll } = useAccountSwitch()

const collapsedSections = useStorage<Record<string, boolean>>('mail-sidebar-collapsed-sections', {
  more: true,
})
const setSectionCollapsed = (key: string | undefined, collapsed: boolean) => {
  if (key) collapsedSections.value[key] = collapsed
}
const isSectionCollapsed = (section: { key?: string }) =>
  !!section.key && !!collapsedSections.value[section.key]

const moreOpen = computed(() => !collapsedSections.value.more)
const moreToggle = (holds: string[]) => {
  const activeFor: string[] = []
  return {
    label: __('More'),
    icon: moreOpen.value ? ChevronUp : ChevronDown,
    to: undefined,
    onClick: () => setSectionCollapsed('more', moreOpen.value),
    activeFor,
    moreToggle: true,
    holds,
  }
}
interface SidebarItem {
  label: string
  mailboxId?: string
  moreToggle?: boolean
  icon?: string | Component | VNode
  to?: RouteLocationRaw
  onClick?: () => void
  activeFor?: string[]
  menuOptions?: InstanceType<typeof Dropdown>['$props']['options']
  suffix?: string
  holds?: string[]
}
const isMoreToggle = (item: SidebarItem) => 'moreToggle' in item
const withMore = <T, M extends { activeFor?: string[] }>(items: T[], more: M[]) =>
  more.length
    ? [
        ...items,
        moreToggle(more.flatMap((item) => item.activeFor ?? [])),
        ...(moreOpen.value ? more : []),
      ]
    : items
const store = userStore()
const { mailboxes, unifiedFolders } = store

const isUnified = computed(() => isUnifiedRoute(route.name))
const queuedSends = useQuery(api.mail.scheduled.list, () =>
  store.accountId && !isUnified.value
    ? { account: store.accountId, waiting_only: true, start: 0, page_length: 1 }
    : false,
)
useIntervalFn(
  () => void queuedSends.refetch().catch(() => {}),
  () => (queuedSends.data?.total ? 30_000 : 120_000),
)

const activeKey = computed(() => {
  if (route.name === 'mail-mailbox' || route.name === 'mail-mail')
    return mailboxIdForParam(route.params.mailbox, mailboxes.data)
  if (isUnified.value) return `unified:${route.params.folder}`
  return route.name
})

const threadDrag = useThreadDrag()

const canDrop = (item: { mailboxId?: string }) =>
  threadDrag.isDragging.value &&
  !!mailboxes.data?.some((m: MailboxData) => m.id === item.mailboxId) &&
  canMoveToMailbox(item.mailboxId, threadDrag.filedIn.value, store.mailboxIds)

const SPRING_OPEN_MS = 500
let springTimer: ReturnType<typeof setTimeout> | undefined
const springOpened = ref(false)
const cancelSpring = () => {
  clearTimeout(springTimer)
  springTimer = undefined
}
watch(threadDrag.isDragging, (dragging) => {
  if (dragging) return
  cancelSpring()
  if (springOpened.value) setSectionCollapsed('more', true)
  springOpened.value = false
})

const onFolderDragOver = (e: DragEvent, item: SidebarItem) => {
  if (isMoreToggle(item)) {
    if (!threadDrag.isDragging.value || moreOpen.value || springTimer) return
    springTimer = setTimeout(() => {
      springTimer = undefined
      springOpened.value = true
      setSectionCollapsed('more', false)
    }, SPRING_OPEN_MS)
    return
  }
  if (!canDrop(item)) return
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  threadDrag.overMailbox.value = item.mailboxId!
}

const onFolderDragLeave = (item: SidebarItem) => {
  if (isMoreToggle(item)) cancelSpring()
  if (threadDrag.overMailbox.value === item.mailboxId) threadDrag.overMailbox.value = ''
}

const onFolderDrop = (e: DragEvent, item: { mailboxId?: string }) => {
  if (!canDrop(item)) return
  e.preventDefault()
  threadDrag.drop(item.mailboxId!)
}

const user = store.userResource

const showFolderModal = ref(false)
const selectedMailbox = ref()
const showDeleteMailbox = ref(false)

const subtitle = computed(() =>
  isUnified.value
    ? __('All accounts')
    : (user.data?.accounts?.find((a) => a.id === store.accountId)?._name ?? ''),
)

const showWidgets = computed(
  () => !isMobile.value && user.data?.is_jmap_configured && !route.meta.isDashboard,
)

const goToMailbox = () => {
  const mailbox = mailboxes.data?.[0]?.id
  if (mailbox)
    router.push({
      name: 'mail-mailbox',
      params: { accountId: store.accountId, mailbox },
    })
  else
    router.push({
      name: 'people-address-books',
      params: { accountId: store.accountId },
    })
}

const unifiedInbox = computed(() => unifiedFolders.data?.find((folder) => folder.slug === 'inbox'))
const allAccounts = computed(() => ({
  label: __('All accounts'),
  active: isUnified.value,
  onSelect: switchToAll,
  unread: unifiedInbox.value?.unread_threads,
}))

const dashboardItems = [
  {
    label: __('Directory'),
    items: [
      {
        label: __('Accounts'),
        icon: Users,
        to: { name: 'mail-accounts' },
        activeFor: ['mail-accounts', 'mail-invites', 'mail-account'],
      },
      {
        label: __('Groups'),
        icon: UsersRound,
        to: { name: 'mail-groups' },
        activeFor: ['mail-groups', 'mail-group'],
      },
      {
        label: __('Mailing Lists'),
        icon: Megaphone,
        to: { name: 'mail-mailing-lists' },
        activeFor: ['mail-mailing-lists', 'mail-mailing-list'],
      },
    ],
  },
  {
    label: __('Domains'),
    items: [
      {
        label: __('Domains'),
        icon: Globe,
        to: { name: 'mail-domains' },
        activeFor: ['mail-domains', 'mail-domain'],
      },
      {
        label: __('DMARC Reports'),
        icon: ShieldCheck,
        to: { name: 'mail-dmarc-reports' },
        activeFor: ['mail-dmarc-reports', 'mail-dmarc-report'],
      },
      {
        label: __('TLS Reports'),
        icon: Lock,
        to: { name: 'mail-tls-reports' },
        activeFor: ['mail-tls-reports', 'mail-tls-report'],
      },
    ],
  },
]

const unreadSuffix = (role: string | null | undefined, unread?: number | null) =>
  role !== 'sent' && role !== 'snoozed' && unread ? String(unread) : ''

const mailboxItems = computed(
  () =>
    mailboxes.data
      ?.filter(
        (mailbox: MailboxData) =>
          (mailbox.subscribed || !!mailbox.role) && !isHiddenFolder(mailbox),
      )
      ?.map((mailbox: MailboxData) => {
        return {
          mailboxId: mailbox.id,
          label: getMailboxName(mailbox),
          icon: h(Icon, {
            name: getIcon(mailbox),
            class: mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined,
          }),
          to: {
            name: 'mail-mailbox',
            params: {
              accountId: store.accountId,
              mailbox: mailboxParam(mailbox.id, mailboxes.data),
            },
          },
          role: mailbox.role,
          suffix: unreadSuffix(mailbox.role, mailbox.unread_threads),
          activeFor: [mailbox.id],
          menuOptions: [
            {
              label: __('Configure'),
              icon: Settings,
              onClick: () => {
                selectedMailbox.value = mailbox
                showFolderModal.value = true
              },
            },
            {
              label: __('Delete'),
              theme: 'red' as const,
              icon: Trash2,
              onClick: () => {
                selectedMailbox.value = mailbox
                showDeleteMailbox.value = true
              },
            },
          ],
        }
      }) || [],
)

const unifiedSidebarItems = computed(() => {
  const folders: UnifiedFolder[] = unifiedFolders.data ?? []
  const toItem = (folder: UnifiedFolder) => ({
    label: folder.name,
    icon: h(Icon, {
      name: unifiedFolderIcon(folder.slug, folders),
      class: folder.color ? FOLDER_ICON_COLOR_MAP[folder.color] : undefined,
    }),
    to: unifiedFolderRoute(folder.slug),
    activeFor: [`unified:${folder.slug}`],
    role: folder.role,
    suffix: unreadSuffix(folder.role, folder.unread_threads),
  })
  const starredItem = {
    label: __('Starred'),
    icon: Star,
    to: unifiedFolderRoute(STARRED_FOLDER),
    activeFor: [`unified:${STARRED_FOLDER}`],
  }
  const { primary, custom, secondary } = groupUnifiedFolders(folders)

  return [
    {
      label: '',
      key: 'lead',
      items: withMore(
        withStarred(primary.map(toItem), (item) => item.role, { ...starredItem, role: null }),
        secondary.map(toItem),
      ),
    },
    ...(custom.length
      ? [{ label: __('My folders'), key: 'folders', items: custom.map(toItem) }]
      : []),
  ]
})

type SectionAction = { label: string; onClick: () => void }
interface SidebarSection {
  key?: string
  label: string
  items: readonly SidebarItem[]
  action?: SectionAction
  collapsible?: boolean
}
const sectionAction = (section: SidebarSection): SectionAction | undefined => section.action

const contactsSection = computed<SidebarSection[]>(() =>
  user.data?.is_jmap_configured
    ? [
        {
          label: '',
          key: 'contacts',
          items: [
            {
              label: __('Contacts'),
              icon: ContactRound,
              to:
                isUnified.value || !store.accountId
                  ? '/contacts'
                  : `/contacts/account/${encodeURIComponent(store.accountId)}/contacts`,
            },
          ],
        },
      ]
    : [],
)

const sidebarItems = computed<SidebarSection[]>(() => {
  if (isUnified.value) return [...unifiedSidebarItems.value, ...contactsSection.value]

  if (route.meta.isDashboard) {
    const pinned = [
      ...(user.data?.is_jmap_configured
        ? [
            {
              label: __('Back to Mail'),
              icon: ArrowLeft,
              onClick: goToMailbox,
            },
          ]
        : []),
      {
        label: __('Overview'),
        icon: House,
        to: { name: 'admin-overview' },
        activeFor: ['admin-overview'],
      },
    ]
    return [{ label: '', items: pinned }, ...dashboardItems]
  }

  const leadMailboxes = mailboxItems.value.filter(
    (item) => item.role && !SECONDARY_MAILBOX_ROLES.includes(item.role),
  )
  const starredItem = {
    label: __('Starred'),
    icon: Star,
    to: { name: 'mail-mailbox', params: { accountId: store.accountId, mailbox: 'starred' } },
    activeFor: ['starred'],
    role: null,
  }
  const queued = queuedSends.data?.total ?? 0
  const outboxItem = {
    label: __('Outbox'),
    icon: CalendarClock,
    to: { name: 'mail-outbox', params: { accountId: store.accountId } },
    activeFor: ['mail-outbox', 'mail-submission'],
    suffix: queued ? String(queued) : '',
  }
  const leadItems = [
    ...withStarred(leadMailboxes, (item) => item.role, starredItem),
    ...(queued ? [outboxItem] : []),
  ]

  const secondaryItems: ((typeof mailboxItems.value)[number] | typeof outboxItem)[] =
    mailboxItems.value
      .filter((item) => item.role && SECONDARY_MAILBOX_ROLES.includes(item.role))
      .sort(
        (a, b) =>
          SECONDARY_MAILBOX_ROLES.indexOf(a.role!) - SECONDARY_MAILBOX_ROLES.indexOf(b.role!),
      )
  if (!queued)
    secondaryItems.splice(
      secondaryItems.findIndex((item) => 'role' in item && item.role === 'archive') + 1,
      0,
      outboxItem,
    )

  const yourFolders = mailboxItems.value.filter((item) => !item.role)
  const newFolder = () => {
    selectedMailbox.value = undefined
    showFolderModal.value = true
  }
  const folders: SidebarSection = {
    label: __('My folders'),
    key: 'folders',
    items: yourFolders.length
      ? yourFolders
      : [{ label: __('New folder'), icon: Plus, to: undefined, onClick: newFolder }],
  }
  if (yourFolders.length) folders.action = { label: __('New folder'), onClick: newFolder }
  return [
    { label: '', key: 'lead', items: withMore(leadItems, secondaryItems) },
    folders,
    ...contactsSection.value,
  ]
})

watch(
  () =>
    sidebarItems.value
      .flatMap((group) => group.items)
      .some(
        (item) =>
          'holds' in item && Array.isArray(item.holds) && item.holds.includes(activeKey.value),
      ),
  (inside) => inside && setSectionCollapsed('more', false),
  { immediate: true },
)
</script>
