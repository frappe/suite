import type { RouteLocationNormalized, RouteParamsGeneric, RouteRecordRaw } from 'vue-router'

import { userStore } from '@/apps/mail/stores/user'
import { openedMailboxId } from '@/apps/mail/utils/unifiedFolders'

import '@/apps/mail/runtime'

const mailboxProps = (route: RouteLocationNormalized) => ({
  ...route.params,
  mailbox: openedMailboxId(
    route.params.accountId,
    route.params.mailbox,
    userStore().mailboxes.data,
  ),
})

const encodeParam = (value: string | string[]) =>
  encodeURIComponent(Array.isArray(value) ? (value[0] ?? '') : value)

const peopleLocation = (list: 'contacts' | 'address-books', params: RouteParamsGeneric) => {
  const item = params.contactName ?? params.addressBookName
  const path = params.accountId
    ? `/contacts/account/${encodeParam(params.accountId)}/${list}`
    : `/contacts/${list}`
  return item ? `${path}/${encodeParam(item)}` : path
}

const ShortcutRedirect = { render: () => null }

export const routes: RouteRecordRaw[] = [
  {
    path: '',
    component: () => import('@/apps/mail/components/LoginLayout.vue'),
    redirect: { name: 'mail-root-shortcut' },
    meta: { frame: 'none' },
    children: [
      {
        path: 'signup',
        name: 'mail-signup',
        component: () => import('@/apps/mail/pages/SignupView.vue'),
        meta: { isLogin: true, allowGuest: true },
      },
      {
        path: 'signup/:requestKey',
        name: 'mail-invite-setup',
        redirect: (to) => `/join/${String(to.params.requestKey)}`,
        meta: { allowGuest: true },
      },
      {
        path: 'login',
        name: 'mail-login',
        component: () => import('@/apps/mail/pages/LoginView.vue'),
        meta: { isLogin: true, allowGuest: true },
      },
      {
        path: 'reset-password',
        name: 'mail-forgot-password',
        component: () => import('@/apps/mail/pages/ForgotPasswordView.vue'),
        meta: { isLogin: true, allowGuest: true },
      },
      {
        path: 'reset-password/:requestKey',
        name: 'mail-reset-password',
        component: () => import('@/apps/mail/pages/ResetPasswordView.vue'),
        props: true,
        meta: { isLogin: true, allowGuest: true },
      },
    ],
  },
  {
    path: 'mime-message/:id',
    name: 'mail-mime-message',
    component: () => import('@/apps/mail/pages/MimeMessageView.vue'),
    props: true,
    meta: { noLayout: true, allowGuest: true, frame: 'none', area: undefined },
  },

  {
    path: '',
    component: () => import('@/apps/mail/pages/MailLayout.vue'),
    children: [
      {
        path: 'all/:folder',
        name: 'mail-unified',
        component: () => import('@/apps/mail/pages/UnifiedFolderView.vue'),
        props: true,
        meta: { scrollsUnderPhoneBar: true },
      },
      {
        path: 'all/:folder/account/:accountId/:threadID',
        name: 'mail-unified-mail',
        component: () => import('@/apps/mail/pages/UnifiedFolderView.vue'),
        props: true,
      },
      { path: 'all-inboxes', redirect: { name: 'mail-unified', params: { folder: 'inbox' } } },
      {
        path: 'all-inboxes/account/:accountId/mailbox/:mailbox/:threadID',
        redirect: (to) => ({
          name: 'mail-unified-mail',
          params: { folder: 'inbox', accountId: to.params.accountId, threadID: to.params.threadID },
        }),
      },
      {
        path: 'account/:accountId/mailbox/:mailbox',
        name: 'mail-mailbox',
        component: () => import('@/apps/mail/pages/MailboxView.vue'),
        props: mailboxProps,
        meta: { scrollsUnderPhoneBar: true },
      },
      {
        path: 'account/:accountId/mailbox/:mailbox/:threadID',
        name: 'mail-mail',
        component: () => import('@/apps/mail/pages/MailboxView.vue'),
        props: mailboxProps,
      },
      {
        path: 'not-ready',
        name: 'mail-not-ready',
        component: () => import('@/apps/mail/pages/MailNotReadyView.vue'),
        meta: { noLayout: true },
      },
      {
        path: 'account/:accountId/compose',
        name: 'mail-compose',
        component: () => import('@/apps/mail/pages/ComposeView.vue'),
        props: true,
        meta: { noLayout: true },
      },
      {
        path: 'account/:accountId/print/:threadID',
        name: 'mail-print',
        component: () => import('@/apps/mail/pages/PrintConversationView.vue'),
        props: (route) => ({
          accountId: route.params.accountId,
          threadID: route.params.threadID,
          view: typeof route.query.view === 'string' ? route.query.view : undefined,
        }),
        meta: { noLayout: true, frame: 'none' },
      },
      {
        path: 'account/:accountId/profile',
        name: 'mail-profile',
        component: () => import('@/apps/mail/pages/ProfileView.vue'),
      },
      {
        path: 'account/:accountId/screener/:senderEmail?',
        redirect: (to) => ({
          name: 'mail-mailbox',
          params: { accountId: to.params.accountId, mailbox: 'inbox' },
        }),
      },
      {
        path: 'account/:accountId/outbox',
        name: 'mail-outbox',
        component: () => import('@/apps/mail/pages/OutboxView.vue'),
        props: true,
      },
      {
        path: 'account/:accountId/outbox/:submissionId',
        name: 'mail-submission',
        component: () => import('@/apps/mail/pages/SubmissionDetailsView.vue'),
        props: true,
      },
      {
        path: 'account/:accountId/address-books/:addressBookName?',
        redirect: (to) => peopleLocation('address-books', to.params),
      },
      {
        path: 'account/:accountId/contacts/:contactName?',
        redirect: (to) => peopleLocation('contacts', to.params),
      },
      {
        path: 'mail-exchanges',
        name: 'mail-exchanges',
        component: () => import('@/apps/mail/pages/ExchangesView.vue'),
        meta: { noLayout: true },
        props: { kind: 'mail' },
      },
      {
        path: 'mail-exchanges/:id',
        name: 'mail-exchange',
        component: () => import('@/apps/mail/pages/ExchangeView.vue'),
        meta: { noLayout: true },
        props: (route) => ({ id: String(route.params.id), kind: 'mail' }),
      },
      {
        path: 'calendar-exchanges',
        name: 'mail-calendar-exchanges',
        component: () => import('@/apps/mail/pages/ExchangesView.vue'),
        meta: { noLayout: true },
        props: { kind: 'calendar' },
      },
      {
        path: 'calendar-exchanges/:id',
        name: 'mail-calendar-exchange',
        component: () => import('@/apps/mail/pages/ExchangeView.vue'),
        meta: { noLayout: true },
        props: (route) => ({ id: String(route.params.id), kind: 'calendar' }),
      },
      {
        path: 'contacts-exchanges',
        name: 'mail-contacts-exchanges',
        component: () => import('@/apps/mail/pages/ExchangesView.vue'),
        meta: { noLayout: true },
        props: { kind: 'contacts' },
      },
      {
        path: 'contacts-exchanges/:id',
        name: 'mail-contacts-exchange',
        component: () => import('@/apps/mail/pages/ExchangeView.vue'),
        meta: { noLayout: true },
        props: (route) => ({ id: String(route.params.id), kind: 'contacts' }),
      },
      {
        path: '',
        name: 'mail-root-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'account/:accountId?',
        name: 'mail-account-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'mailbox/:mailbox?/:threadID?',
        name: 'mail-mailbox-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'address-books/:addressBookName?',
        redirect: (to) => peopleLocation('address-books', to.params),
      },
      {
        path: 'contacts/:contactName?',
        redirect: (to) => peopleLocation('contacts', to.params),
      },
    ],
  },
]
