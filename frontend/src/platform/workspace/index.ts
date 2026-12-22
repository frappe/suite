import { readonly, ref } from 'vue'

import { api, client } from '@/api'

interface WorkspaceInfo {
  workspace_name: string
  workspace_logo: string
  allow_public_links?: boolean
  first_day_of_the_week?: string
}

const hasServerBoot = window.suite_workspace_name !== undefined

const workspaceName = ref(window.suite_workspace_name?.trim() ?? '')
const workspaceLogo = ref(window.suite_workspace_logo ?? '')
const allowPublicLinks = ref(window.suite_allow_public_links ?? true)
const weekStartDay = ref(window.first_day_of_the_week || 'Sunday')

export const firstDayOfWeek = readonly(weekStartDay)

function setWorkspace(data: WorkspaceInfo) {
  workspaceName.value = data.workspace_name.trim()
  workspaceLogo.value = data.workspace_logo
  if (data.allow_public_links !== undefined) allowPublicLinks.value = data.allow_public_links
  if (data.first_day_of_the_week) weekStartDay.value = data.first_day_of_the_week
}

let devFetchStarted = false
let refreshing: Promise<void> | null = null

function refreshWorkspace() {
  if (refreshing) return refreshing
  refreshing = client
    .query(api.suite.site.get)
    .then(setWorkspace)
    .catch(() => {})
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

function ensureWorkspaceLoaded() {
  if (hasServerBoot || devFetchStarted) return
  devFetchStarted = true
  void client
    .query(api.suite.site.get)
    .then(setWorkspace)
    .catch(() => {
      devFetchStarted = false
    })
}

export function useWorkspace() {
  ensureWorkspaceLoaded()
  return {
    workspaceName: readonly(workspaceName),
    workspaceLogo: readonly(workspaceLogo),
    allowPublicLinks: readonly(allowPublicLinks),
    firstDayOfWeek,
    setWorkspace,
    refreshWorkspace,
  }
}
