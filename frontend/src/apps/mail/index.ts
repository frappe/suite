import { defineAsyncComponent, getCurrentInstance, onScopeDispose, watch } from 'vue'

import { api, useQuery } from '@/api'
import MailIcon from '@/apps/mail/AreaIcon.vue'
import type { MountedComposeHost } from '@/apps/mail/composables/mountComposeHost'
import { showMailReminder } from '@/apps/mail/reminders'
import { loadAccountExport, loadAccountImport } from '@/apps/mail/settings'
import type { MailRecipient } from '@/apps/mail/types'
import type { AreaDefinition } from '@/platform/contracts'
import { toast } from '@/platform/feedback'
import { realtime } from '@/platform/realtime'
import type { Reminder } from '@/platform/reminders'
import { hasCapabilities, useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

const MAIL_LIST_PATH =
  /^\/mail(?:\/account\/[^/]+(?:\/mailbox\/[^/]+|\/profile|\/outbox(?:\/[^/]+)?)?|\/mailbox(?:\/[^/]+)?|\/all\/[^/]+|\/all-inboxes|\/not-ready)?\/?$/

export const mailArea: AreaDefinition = {
  id: 'mail',
  label: () => __('Mail'),
  icon: MailIcon,
  to: '/mail',
  skeleton: {
    sidebarTitle: () => __('Mail'),
    pane: 'list',
    phoneHeader: true,
    shellPhoneChrome: (path) => MAIL_LIST_PATH.test(path),
  },
  requires: ['jmap'],
  phonePlacement: 'account',
  menuIcon: 'lucide-mail',
  installable: true,
  phoneNav: defineAsyncComponent(() => import('@/apps/mail/components/mobile/MailTabBar.vue')),
  loadRoutes: () => import('@/apps/mail/routes'),
}

export type { MailSettingsTabId } from '@/apps/mail/utils/composables'

export function installMailReminders({ open }: { open: (path: string) => void }): () => void {
  const session = useSession()
  let stopListening: (() => void) | undefined
  const stopWatching = watch(
    () => session.status.value === 'authenticated' && hasCapabilities(mailArea.requires, session),
    (hasMail) => {
      stopListening?.()
      stopListening = hasMail
        ? realtime.subscribe<Reminder>('mail_reminder', (reminder) => {
            void showMailReminder(reminder, open)
          })
        : undefined
    },
    { immediate: true },
  )
  return () => {
    stopWatching()
    stopListening?.()
  }
}

export function installDraftSessionEnd(): void {
  const session = useSession()
  const drafts = () => import('@/apps/mail/composables/draftSaver')
  session.onLogout(async () => (await drafts()).flushDraftSavers(), { whileSignedIn: true })
  session.onLogout(async () => {
    const user = session.user.value?.id
    ;(await drafts()).stopDraftSavers()
    if (user) await (await import('@/apps/mail/utils/draftCopies')).clearDraftCopies(user)
  })
}

export { mailSettings } from '@/apps/mail/settings'

export const loadMailAdminRoutes = () => import('@/apps/mail/adminRoutes')
export const loadMailAdminUsers = () => import('@/apps/mail/pages/dashboard/AdminUsersView.vue')
export const loadStorageLimitDialog = () =>
  import('@/apps/mail/components/Modals/StorageLimitDialog.vue')

export type InboxSummary = import('@/apps/mail/client/generated').InboxSummaryOutput

export function useInboxSummary(enabled: () => boolean = () => true) {
  return useQuery(api.mail.inbox.summary, () => (enabled() ? {} : false))
}

export type { MailRecipient } from '@/apps/mail/types'
export { useDefaultMailAccount } from '@/apps/mail/defaultAccount'
export { composeLink } from '@/apps/mail/utils/composeLink'

interface MailCompose {
  compose(to: readonly MailRecipient[]): Promise<void>
}

export function useMailCompose(): MailCompose {
  const context = getCurrentInstance()?.appContext
  if (!context) throw new Error('useMailCompose() must be called in a component setup')
  let host: Promise<MountedComposeHost> | undefined
  let disposed = false
  onScopeDispose(() => {
    disposed = true
    void host?.then(
      (mounted) => mounted.unmount(),
      () => {},
    )
  })
  const mount = () =>
    import('@/apps/mail/composables/mountComposeHost').then((module) =>
      module.mountComposeHost(context),
    )
  return {
    compose: async (to) => {
      host ??= mount().catch((error: unknown) => {
        host = undefined
        throw error
      })
      let mounted: MountedComposeHost
      try {
        mounted = await host
      } catch (error) {
        console.error('Could not load Mail’s composer', error)
        toast.error(__('Mail could not open. Check your connection and try again.'))
        return
      }
      if (!disposed) await mounted.compose(to)
    },
  }
}

export const MailStorageUsage = defineAsyncComponent(
  () => import('@/apps/mail/components/Settings/MailStorageUsage.vue'),
)

export const AccountImport = defineAsyncComponent(loadAccountImport)
export const AccountExport = defineAsyncComponent(loadAccountExport)

export const MailRegionSettings = defineAsyncComponent(
  () => import('@/apps/mail/components/Settings/MailRegionSettings.vue'),
)

export const SearchPersonSheet = defineAsyncComponent(
  () => import('@/apps/mail/components/mobile/SearchPersonSheet.vue'),
)
