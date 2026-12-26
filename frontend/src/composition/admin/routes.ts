import { defineComponent, h, type Component } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

import { loadMailAdminRoutes, loadMailAdminUsers } from '@/apps/mail'

const mail = await loadMailAdminRoutes()

let UsersPage: Component | undefined
async function loadUsersPage() {
  if (UsersPage) return UsersPage
  const [{ default: UsersView }, { default: MailAdminUsers }] = await Promise.all([
    import('./UsersView.vue'),
    loadMailAdminUsers(),
  ])
  return (UsersPage ??= defineComponent({
    setup: () => () => h(UsersView, { MailAdminUsers }),
  }))
}

export const routes: RouteRecordRaw[] = [
  {
    path: '',
    component: () => import('./AdminLayout.vue'),
    children: [
      { path: '', name: 'admin-overview', component: () => import('./OverviewView.vue') },
      { path: 'users', name: 'mail-accounts', component: loadUsersPage },
      {
        path: 'users/invitations',
        name: 'admin-invitations',
        component: loadUsersPage,
      },
      { path: 'storage', name: 'admin-storage', component: () => import('./StorageView.vue') },
      { path: 'security', name: 'admin-security', component: () => import('./SecurityView.vue') },
      { path: 'settings', name: 'admin-settings', component: () => import('./SettingsView.vue') },
      ...mail.routes,
    ],
  },
]
