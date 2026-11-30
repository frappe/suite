import { readonly, ref } from 'vue'

import { api, client } from '@/api'

interface WorkspaceInfo {
  workspace_name: string
  workspace_logo: string
}

const hasServerBoot = window.suite_workspace_name !== undefined

const workspaceName = ref(window.suite_workspace_name?.trim() ?? '')
const workspaceLogo = ref(window.suite_workspace_logo ?? '')

function setWorkspace(data: WorkspaceInfo) {
  workspaceName.value = data.workspace_name.trim()
  workspaceLogo.value = data.workspace_logo
}

let devFetchStarted = false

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
    setWorkspace,
  }
}
