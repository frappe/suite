import type { RouteRecordRaw } from 'vue-router'

import { peopleGuard } from '@/apps/people/router'

const ShortcutRedirect = { render: () => null }

export const routes: RouteRecordRaw[] = [
  {
    path: '',
    component: () => import('@/apps/people/pages/PeopleLayout.vue'),
    children: [
      {
        path: 'account/:accountId/contacts',
        name: 'people-contacts',
        component: () => import('@/apps/people/pages/ContactsView.vue'),
        props: true,
      },
      {
        path: 'account/:accountId/contacts/:contactName',
        name: 'people-contact',
        component: () => import('@/apps/people/pages/ContactView.vue'),
        props: true,
      },
      {
        path: 'account/:accountId/address-books',
        name: 'people-address-books',
        component: () => import('@/apps/people/pages/AddressBooksView.vue'),
        props: true,
      },
      {
        path: 'account/:accountId/address-books/:addressBookName',
        name: 'people-address-book',
        component: () => import('@/apps/people/pages/AddressBookView.vue'),
        props: true,
      },
      {
        path: '',
        name: 'people-root-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'account/:accountId?',
        name: 'people-account-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'contacts/:contactName?',
        name: 'people-contacts-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
      {
        path: 'address-books/:addressBookName?',
        name: 'people-address-books-shortcut',
        component: ShortcutRedirect,
        meta: { shortcut: true },
      },
    ].map((route) => ({ ...route, beforeEnter: peopleGuard })),
  },
]
