import type { RouteMeta, RouteRecordRaw } from 'vue-router'

import { bootRoots } from '@/apps/drive/client/roots'

import { missingRootRedirect, type RootedDestination } from './missingRoot'
import { RECOVERY_COPIES_TITLE } from './recoveryCopies'

function enter(destination: RootedDestination) {
  return (to: { query: Record<string, unknown> }) =>
    missingRootRedirect(destination, bootRoots(), to.query.root) ?? true
}

function meta(title: string, allowGuest = false): RouteMeta {
  return { area: 'files', frame: 'shell', scroll: 'shell', allowGuest, title }
}

export const routes: RouteRecordRaw[] = [
  {
    path: '',
    name: 'files',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'personal' },
    meta: meta('My files'),
    beforeEnter: enter('personal'),
  },
  {
    path: 'organization',
    name: 'files-organization',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'organization' },
    meta: meta('Organization files'),
    beforeEnter: enter('organization'),
  },
  {
    path: 'f/:node/:slug?',
    name: 'files-folder',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'folder' },
    meta: meta('Drive', true),
  },
  {
    path: 'shared-with-me',
    name: 'files-shared-with-me',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'shared' },
    meta: meta('Shared with me'),
  },
  {
    path: 'recent',
    name: 'files-recent',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'recent' },
    meta: meta('Recent'),
  },
  {
    path: 'starred',
    name: 'files-starred',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'starred' },
    meta: meta('Starred'),
  },
  {
    path: 'trash',
    name: 'files-trash',
    component: () => import('./FilesPage.vue'),
    props: { destination: 'trash' },
    meta: meta('Trash'),
    beforeEnter: enter('trash'),
  },
  {
    path: 'recovery',
    name: 'files-recovery',
    component: () => import('./RecoveryPage.vue'),
    meta: meta(RECOVERY_COPIES_TITLE),
  },
]
