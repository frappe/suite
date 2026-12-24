import { toast } from 'frappe-ui'
import { reactive } from 'vue'

import type { DocumentSession, DocumentVersion } from '@/apps/drive'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type PanelSession = Pick<DocumentSession, 'versions'>

interface PanelLists {
  versions: DocumentVersion[]
  versionsCursor: string | null
  isLoading: boolean
  loadingCursor: string | null
}

type VersionChanges = Parameters<PanelSession['versions']['update']>[1]

export function showError(error: unknown, fallback: string) {
  if (error instanceof TransportError && error.type !== 'NetworkError') {
    toast.error(__(error.message))
    return
  }

  toast.error(fallback)
}

async function loadVersions(session: PanelSession, lists: PanelLists) {
  lists.isLoading = true
  try {
    const page = await session.versions.list()
    lists.versions = page.rows
    lists.versionsCursor = page.next_cursor
  } catch (error) {
    showError(error, __('Could not load this panel'))
  } finally {
    lists.isLoading = false
  }
}

async function loadMoreVersions(session: PanelSession, lists: PanelLists) {
  const cursor = lists.versionsCursor
  if (!cursor || lists.loadingCursor === cursor) {
    return
  }

  lists.loadingCursor = cursor
  try {
    const page = await session.versions.list(cursor)
    if (lists.versionsCursor !== cursor) {
      return
    }

    lists.versions = [...lists.versions, ...page.rows]
    lists.versionsCursor = page.next_cursor
  } catch (error) {
    showError(error, __('Could not load more versions'))
  } finally {
    if (lists.loadingCursor === cursor) {
      lists.loadingCursor = null
    }
  }
}

async function saveVersion(
  session: PanelSession,
  lists: PanelLists,
  label: string,
  saveFirst: () => Promise<void>,
) {
  try {
    await saveFirst()
  } catch (error) {
    toast.error(error instanceof Error ? error.message : __('Could not save a version'))
    return false
  }

  try {
    await session.versions.create('named', label)
  } catch (error) {
    showError(error, __('Could not save a version'))
    return false
  }

  toast.success(__('Version saved'))
  await loadVersions(session, lists)
  return true
}

function renameChanges(version: DocumentVersion, label: string): VersionChanges {
  if (version.kind === 'auto') {
    return { label, pinned: true }
  }

  return { label }
}

async function renameVersion(
  session: PanelSession,
  lists: PanelLists,
  version: DocumentVersion,
  label: string,
) {
  const changes = renameChanges(version, label)
  try {
    await session.versions.update(String(version.seq), changes)
  } catch (error) {
    if (error && typeof error === 'object' && 'type' in error && error.type === 'DriveNotFound') {
      toast.error(__('This version no longer exists'))
      await loadVersions(session, lists)
      return null
    }

    showError(error, __('Could not rename the version'))
    return null
  }

  const renamed = { ...version, label, pinned: Number(changes.pinned ?? version.pinned) }
  lists.versions = lists.versions.map((row) => (row.seq === version.seq ? renamed : row))
  return renamed
}

export function useDocumentPanel(session: PanelSession) {
  const lists = reactive<PanelLists>({
    versions: [],
    versionsCursor: null,
    isLoading: false,
    loadingCursor: null,
  })

  return {
    lists,
    loadVersions: () => loadVersions(session, lists),
    loadMoreVersions: () => loadMoreVersions(session, lists),
    saveVersion: (label: string, saveFirst: () => Promise<void>) =>
      saveVersion(session, lists, label, saveFirst),
    renameVersion: (version: DocumentVersion, label: string) =>
      renameVersion(session, lists, version, label),
  }
}

export const ciExperiment = 1798106209
