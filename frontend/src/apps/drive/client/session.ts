import { computed, readonly, ref, type Ref } from 'vue'

import { api, client } from '@/api'
import type { ImperativeClient } from '@/platform/server-state/types'
import { getCookieSessionUser } from '@/platform/session'
import {
  isRefusal,
  TransportError,
  type RequestContext,
  type RequestScope,
} from '@/platform/transport'

import { onAccessChange } from './accessChanges'
import type {
  NodeThreadsOutput,
  NodeThreadsOutputThreadShape,
  NodeVersionsOutput,
  NodeVersionsOutputVersionShape,
} from './generated'
import { driveLinks } from './links'
import { openMediaReader, type MediaHandle } from './mediaReader'
import { folderOf } from './nodes'
import { createStar } from './star'
import {
  canManage,
  documentPanels,
  type DocumentPanel,
  type DriveAccess,
  type DriveBreadcrumb,
  type DriveNode,
} from './types'

export const ACCESS_REFRESH_MS = 5 * 60_000
export { MEDIA_REFRESH_MS, type MediaHandle, type MediaStatus } from './mediaReader'
export type SessionState = 'Active' | 'Trashed' | 'Refused'
export { CredentialOverflowError } from './links'

export type CredentialFetch = (url: string, init?: RequestInit) => Promise<Response>
export interface CredentialGroup {
  readonly context: RequestContext
  nodeIds: string[]
  fetch: CredentialFetch
}

export type DocumentThread = NodeThreadsOutputThreadShape
export type DocumentVersion = NodeVersionsOutputVersionShape

export interface CredentialGrouper {
  readonly context: RequestContext
  readonly heldContext: RequestContext
  heldContextFor(nodeIds: readonly string[]): RequestContext
  group(nodeIds: readonly string[]): CredentialGroup[]
  fetch: CredentialFetch
  fetchHeld: CredentialFetch
}
export interface DocumentSession {
  readonly nodeId: string
  readonly contentDoctype: string
  readonly contentDocname: string
  readonly title: Readonly<Ref<string>>
  readonly state: Readonly<Ref<SessionState>>
  readonly access: Readonly<Ref<DriveAccess>>
  readonly canShare: Readonly<Ref<boolean>>
  readonly panels: Readonly<Ref<readonly DocumentPanel[]>>
  readonly folder: Readonly<Ref<DriveBreadcrumb | null>>
  readonly editedAt: string | null
  readonly createdAt: string | null
  readonly createdBy: string | null
  readonly isStarred: Readonly<Ref<boolean>>
  readonly canStar: Readonly<Ref<boolean>>
  setStarred(starred: boolean): Promise<void>
  rename(title: string): Promise<DriveNode>
  share(): Promise<void>
  copy(parent: string, title?: string): Promise<DriveNode>
  comments: {
    list(resolved?: boolean): Promise<NodeThreadsOutput>
    create(
      anchor: string,
      text: string,
      authorName?: string,
      clientId?: string,
    ): Promise<{ name: string }>
    reply(thread: string, text: string, authorName?: string, clientId?: string): Promise<unknown>
    resolve(thread: string, resolved: boolean): Promise<unknown>
    edit(comment: string, text: string): Promise<unknown>
    remove(comment: string): Promise<unknown>
    reanchor(anchors: Record<string, string>): Promise<unknown>
  }
  versions: {
    list(cursor?: string): Promise<NodeVersionsOutput>
    create(kind?: 'auto' | 'named' | 'milestone', label?: string): Promise<unknown>
    update(
      seq: string,
      changes: {
        label?: string
        pinned?: boolean
      },
    ): Promise<unknown>
    remove(seq: string): Promise<unknown>
    contentUrl(seq: string): string
    restore(seq: string): Promise<unknown>
  }
  media(id: string): MediaHandle
  readonly credentials: CredentialGrouper
  refreshAccess(token?: string | null): Promise<void>
  onAccessRefresh?(listener: (fresh: { state: SessionState; role: number }) => void): () => void
  dispose(): void
}

export type ShareOpener = (node: string) => Promise<void>
const openShareDialog: ShareOpener = async (node) => {
  const { presentShareDialog } = await import('@/apps/drive/files/features/share/present')
  await presentShareDialog(node)
}
interface SessionDependencies {
  client?: ImperativeClient
  node?: DriveNode
  share?: ShareOpener
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'>
  signedIn?: () => string | null
  setInterval?: typeof globalThis.setInterval
  clearInterval?: typeof globalThis.clearInterval
}
export async function openDriveDocumentSession(
  nodeId: string,
  dependencies: SessionDependencies = {},
): Promise<DocumentSession> {
  const requester = dependencies.client ?? client
  const signedIn = dependencies.signedIn ?? getCookieSessionUser
  const controller = new AbortController()
  const node =
    dependencies.node ??
    (await requester.query(
      api.drive.nodes.get,
      {
        node: nodeId,
        expand: 'access,breadcrumbs',
      },
      {
        signal: controller.signal,
      },
    ))
  if (!node.content_doctype || !node.content_docname) {
    throw new Error(`Drive node ${nodeId} is not a content document`)
  }
  if (!node.access?.via_link && signedIn()) {
    void requester
      .mutation(
        api.drive.nodes.visit,
        {
          node: nodeId,
        },
        {
          signal: controller.signal,
          silent: true,
        },
      )
      .catch(() => {})
  }
  const title = ref(node.title)
  const state = ref<SessionState>(toSessionState(node))
  const access = ref<DriveAccess>(node.access ?? {})
  const folder = ref<DriveBreadcrumb | null>(folderOf(node))
  const star = createStar(
    requester,
    nodeId,
    node.favourite ?? false,
    () => state.value === 'Active' && !access.value.via_link && !!signedIn(),
    controller.signal,
  )
  let disposed = false
  let refreshes = 0
  const refreshListeners = new Set<(fresh: { state: SessionState; role: number }) => void>()
  const refreshAccess = async (token?: string | null) => {
    if (disposed) return
    if (token) driveLinks.seed(token, nodeId)
    const read = ++refreshes
    try {
      const fresh = await requester.query(
        api.drive.nodes.get,
        {
          node: nodeId,
          expand: 'access',
        },
        {
          signal: controller.signal,
        },
      )
      if (disposed || read !== refreshes) return
      const nextState = toSessionState(fresh)
      const nextAccess = fresh.access ?? {}
      if (nextState !== 'Refused') {
        for (const listener of [...refreshListeners]) {
          listener({ state: nextState, role: nextAccess.role ?? 0 })
        }
      }
      title.value = fresh.title
      state.value = nextState
      access.value = nextAccess
      star.isStarred.value = fresh.favourite ?? false
    } catch (error) {
      if (disposed || read !== refreshes) return
      if (!isRefusal(error)) return

      if (!signedIn()) return

      state.value = 'Refused'
      access.value = {}
    }
  }
  const targetWindow = dependencies.window ?? (typeof window === 'undefined' ? undefined : window)
  const setEvery = dependencies.setInterval ?? globalThis.setInterval
  const clearEvery = dependencies.clearInterval ?? globalThis.clearInterval
  const accessTimer = setEvery(() => void refreshAccess(), ACCESS_REFRESH_MS)
  const mediaReader = openMediaReader(nodeId, {
    client: requester,
    window: targetWindow,
    setInterval: setEvery,
    clearInterval: clearEvery,
  })
  const onFocus = () => void refreshAccess()
  targetWindow?.addEventListener('focus', onFocus)
  const stopAccessChanges = onAccessChange(nodeId, () => void refreshAccess())
  return {
    nodeId,
    contentDoctype: node.content_doctype,
    contentDocname: node.content_docname,
    title: readonly(title),
    state: readonly(state),
    access: readonly(access),
    canShare: computed(() => canShare(state.value, access.value)),
    panels: computed(() => documentPanels(access.value, !!signedIn())),
    folder: readonly(folder),
    editedAt: node.content_modified ?? node.modified,
    createdAt: node.creation,
    createdBy: node.owner?.full_name ?? null,
    ...star,
    async rename(nextTitle) {
      const updated = await requester.mutation(
        api.drive.nodes.rename,
        {
          node: nodeId,
          title: nextTitle,
        },
        {
          signal: controller.signal,
          silent: true,
        },
      )
      title.value = updated.title
      return updated
    },
    async share() {
      await (dependencies.share ?? openShareDialog)(nodeId)
      await refreshAccess()
    },
    copy: (parent, nextTitle) =>
      requester.mutation(
        api.drive.nodes.copy,
        {
          node: nodeId,
          parent_node: parent,
          title: nextTitle,
        },
        {
          signal: controller.signal,
        },
      ),
    comments: {
      list: (resolved) =>
        requester.query(
          api.drive.threads.list,
          {
            node: nodeId,
            resolved,
          },
          {
            signal: controller.signal,
          },
        ),
      create: (anchor, text, authorName, clientId) =>
        requester.mutation(
          api.drive.threads.create,
          {
            node: nodeId,
            anchor,
            text,
            author_name: authorName,
            client_id: clientId,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      reply: (thread, text, authorName, clientId) =>
        requester.mutation(
          api.drive.comments.create,
          {
            node: nodeId,
            thread,
            text,
            author_name: authorName,
            client_id: clientId,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      resolve: (thread, resolved) =>
        requester.mutation(
          api.drive.threads.resolve,
          {
            node: nodeId,
            thread,
            resolved,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      edit: (comment, text) =>
        requester.mutation(
          api.drive.comments.update,
          {
            node: nodeId,
            comment,
            text,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      remove: (comment) =>
        requester.mutation(
          api.drive.comments.delete,
          {
            node: nodeId,
            comment,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      reanchor: (anchors) =>
        requester.mutation(
          api.drive.threads.reanchor,
          {
            node: nodeId,
            anchors,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
    },
    versions: {
      list: (cursor) =>
        requester.query(
          api.drive.versions.list,
          {
            node: nodeId,
            cursor,
          },
          {
            signal: controller.signal,
          },
        ),
      create: (kind, label) =>
        requester.mutation(
          api.drive.versions.create,
          {
            node: nodeId,
            kind,
            label,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      update: (seq, changes) =>
        requester.mutation(
          api.drive.versions.update,
          {
            node: nodeId,
            seq,
            ...changes,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      remove: (seq) =>
        requester.mutation(
          api.drive.versions.delete,
          {
            node: nodeId,
            seq,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
      contentUrl: (seq) =>
        `/api/suite/drive/nodes/${encodeURIComponent(nodeId)}/versions/${encodeURIComponent(seq)}/content`,
      restore: (seq) =>
        requester.mutation(
          api.drive.versions.restore,
          {
            node: nodeId,
            seq,
          },
          {
            signal: controller.signal,
            silent: true,
          },
        ),
    },
    media: mediaReader.media,
    credentials: documentCredentials(nodeId),
    refreshAccess,
    onAccessRefresh(listener) {
      refreshListeners.add(listener)
      return () => refreshListeners.delete(listener)
    },
    dispose() {
      if (disposed) return
      disposed = true
      refreshListeners.clear()
      controller.abort()
      clearEvery(accessTimer)
      mediaReader.dispose()
      targetWindow?.removeEventListener('focus', onFocus)
      stopAccessChanges()
    },
  }
}

export function documentCredentials(nodeId: string): CredentialGrouper {
  return {
    context: {
      partition: () => driveLinks.partition([nodeId]),
      scope: () => driveLinks.scope([nodeId]),
    },
    heldContext: {
      partition: () => driveLinks.partition(),
      scope: () => driveLinks.scopeHeld([nodeId]),
    },
    heldContextFor: (nodeIds) => ({
      partition: () => driveLinks.partition(),
      scope: () => driveLinks.scopeHeld([nodeId, ...nodeIds]),
    }),
    group: (nodeIds) =>
      driveLinks.group(nodeIds, [nodeId]).map((group) => ({
        nodeIds: group.nodeIds,
        context: {
          partition: () => driveLinks.partition([nodeId, ...group.nodeIds]),
          scope: () => driveLinks.scope([nodeId, ...group.nodeIds]),
        },
        fetch: (url, init) => fetchWith(group.scope, url, init),
      })),
    fetch: (url, init) => fetchWith(driveLinks.scope([nodeId]), url, init),
    fetchHeld: (url, init) => fetchWith(driveLinks.scopeHeld([nodeId]), url, init),
  }
}
async function fetchWith(
  scope: RequestScope,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const own = new URL(url, window.location.href).origin === window.location.origin
  const headers = new Headers(own ? scope.headers : undefined)
  new Headers(init.headers).forEach((value, name) => headers.set(name, value))
  const response = await globalThis.fetch(url, {
    ...init,
    headers,
  })
  if (!own) return response
  if (response.ok)
    scope.settled?.({
      ok: true,
      output: undefined,
    })
  else
    scope.settled?.({
      ok: false,
      error: await responseError(response),
    })
  return response
}

async function responseError(response: Response): Promise<TransportError> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null)
  const errors = body && typeof body === 'object' && 'errors' in body ? body.errors : undefined
  const first: unknown = Array.isArray(errors) ? errors[0] : undefined
  const firstType = first && typeof first === 'object' && 'type' in first ? first.type : undefined
  const legacyType =
    body && typeof body === 'object' && 'exc_type' in body ? body.exc_type : undefined
  const type = [firstType, legacyType].find((value): value is string => typeof value === 'string')
  return new TransportError({
    type: type ?? 'RequestError',
    message: response.statusText,
    status: response.status,
  })
}

export function canShare(state: SessionState, access: DriveAccess): boolean {
  return state === 'Active' && canManage({ access })
}

function toSessionState(node: DriveNode): SessionState {
  if ((node.access?.role ?? 0) < 10) return 'Refused'
  return node.state === 'Trashed' ? 'Trashed' : 'Active'
}
