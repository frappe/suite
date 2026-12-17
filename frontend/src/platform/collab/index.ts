import {
  compressGzip,
  openDeviceStore,
  openRoom,
  readSavedState,
  watchRooms,
  type CollabAdapter,
  type CollabEndpoints,
  type CollabRoom,
  type DeviceStore,
  type Opened,
  type VersionRestored,
} from '@suite/collab-client'

import { getRealtimeSocket } from '@/platform/realtime'
import { getCookieSessionUser } from '@/platform/session'
import {
  createTransport,
  type BytesTransport,
  type HttpMethod,
  type Operation,
} from '@/platform/transport'

export {
  ADOPT,
  APPLIED_UPDATE,
  MERGED_UPDATE,
  CollabOpenError,
  isRecoverable,
  sizeCheck,
  type Blocked,
  type CollabAdapter,
  type CollabRoom,
  type DeviceStore,
  type Fault,
  type Limits,
  type LostAccess,
  type Opened,
  type Peer,
  type RecoveryRecord,
  type RestoreResult,
  type RoomPresence,
  type RoomStatus,
  type VersionRestored,
} from '@suite/collab-client'

export interface CollabSession {
  nodeId: string
  credentials: { fetch: (url: string, init?: RequestInit) => Promise<Response> }
  title: { readonly value: string }
  onAccessRefresh?: (listener: (fresh: { state: string; role: number }) => void) => () => void
}

function contentOperation(id: string, method: HttpMethod, path: string): Operation {
  return {
    id,
    owner: 'content',
    method,
    path,
    pathParams: ['node'],
    nodeParams: ['node'],
  }
}

const OPEN = contentOperation('document_get', 'GET', '{node}/document')
const PULL = contentOperation('updates_get', 'GET', '{node}/updates')
const PUSH = contentOperation('updates_post', 'POST', '{node}/updates')
const SESSION = contentOperation('sessions_post', 'POST', '{node}/sessions')
const SUSPECT = contentOperation('suspect_post', 'POST', '{node}/suspect')
const RENDER = contentOperation('html_post', 'POST', '{node}/html')
const RESTORE = contentOperation('restore_post', 'POST', '{node}/restore')
const CANCEL_RESTORE = contentOperation('restore_cancel_post', 'POST', '{node}/restore/cancel')
const STAGE: Operation = {
  ...contentOperation('stage_put', 'PUT', '{node}/stage/{stage_id}/{piece_index}'),
  pathParams: ['node', 'stage_id', 'piece_index'],
}

type SessionRequest = {
  sid: string
  claim?: NonNullable<Parameters<CollabEndpoints['session']>[1]>
}
type ContentRequest =
  | { stage_id: string }
  | SessionRequest
  | { rev: number }
  | { seen_rev: number; version: number }
  | { token: string }

function jsonBody(value: ContentRequest) {
  return new TextEncoder().encode(JSON.stringify(value))
}

async function maybeCompressBody(
  body: Uint8Array<ArrayBuffer>,
  headers: Record<string, string>,
  options?: { keepalive?: boolean; compress?: boolean },
) {
  const gz = options?.compress && !options.keepalive ? await compressGzip(body) : null
  return gz ? { body: gz, headers: { ...headers, 'Content-Encoding': 'gzip' } } : { body, headers }
}

function syncEndpoints(
  transport: BytesTransport,
  node: string,
  headers: Record<string, string>,
): Pick<CollabEndpoints, 'open' | 'pull' | 'push'> {
  return {
    open: (sid) => {
      const openHeaders = sid ? { ...headers, 'X-Collab-Sid': sid } : headers
      return transport.requestBytes(OPEN, { node }, { headers: openHeaders })
    },
    pull: (sinceRev, epoch) => {
      const input = {
        node,
        since_rev: sinceRev,
        q_epoch: epoch,
      }
      return transport.requestBytes(PULL, input, { headers })
    },
    push: async (body, options) => {
      const prepared = await maybeCompressBody(body, headers, options)
      const bytesOptions = {
        body: prepared.body,
        keepalive: options?.keepalive,
        headers: prepared.headers,
      }
      return transport.requestBytes(PUSH, { node }, bytesOptions)
    },
  }
}

function stagingEndpoints(
  transport: BytesTransport,
  node: string,
  headers: Record<string, string>,
): Pick<CollabEndpoints, 'stage' | 'render'> {
  return {
    stage: async (stageId, pieceIndex, body, options) => {
      const input = {
        node,
        stage_id: stageId,
        piece_index: pieceIndex,
      }
      const prepared = await maybeCompressBody(body, headers, options)
      return transport.requestBytes(STAGE, input, {
        body: prepared.body,
        headers: prepared.headers,
      })
    },
    render: (stageId) => {
      const body = jsonBody({ stage_id: stageId })
      return transport.requestBytes(RENDER, { node }, { body, headers })
    },
  }
}

function sessionEndpoints(
  transport: BytesTransport,
  node: string,
  headers: Record<string, string>,
): Pick<CollabEndpoints, 'session' | 'suspect'> {
  return {
    session: (sessionId, claim) => {
      const sessionClaim: SessionRequest = { sid: sessionId }
      if (claim) {
        sessionClaim.claim = claim
      }

      const body = jsonBody(sessionClaim)
      return transport.requestBytes(SESSION, { node }, { body, headers })
    },
    suspect: (rev) => {
      const body = jsonBody({ rev })
      return transport.requestBytes(SUSPECT, { node }, { body, headers })
    },
  }
}

function restoreEndpoints(
  transport: BytesTransport,
  node: string,
  headers: Record<string, string>,
): Pick<CollabEndpoints, 'beginRestore' | 'cancelRestore'> {
  return {
    beginRestore: (seenRev, version) => {
      const body = jsonBody({ seen_rev: seenRev, version })
      return transport.requestBytes(RESTORE, { node }, { body, headers })
    },
    cancelRestore: (token) => {
      const body = jsonBody({ token })
      return transport.requestBytes(CANCEL_RESTORE, { node }, { body, headers })
    },
  }
}

function contentEndpoints(
  session: Pick<CollabSession, 'nodeId' | 'credentials'>,
  expectedUser: string,
): CollabEndpoints {
  const transport = createTransport({
    fetch: (url, init) => session.credentials.fetch(String(url), init),
  })
  const node = session.nodeId
  const headers = { 'X-Expected-User': expectedUser }
  return {
    ...syncEndpoints(transport, node, headers),
    ...stagingEndpoints(transport, node, headers),
    ...sessionEndpoints(transport, node, headers),
    ...restoreEndpoints(transport, node, headers),
  }
}

function signedIn() {
  return getCookieSessionUser() ?? 'Guest'
}

const deviceStores = new Map<string, Promise<DeviceStore | null>>()

function deviceStore(app: string, user: string) {
  const storeKey = user === 'Guest' ? 'guest' : user
  const name = `suite-collab:${app}:${location.host}:${storeKey}`
  let store = deviceStores.get(name)
  if (!store) {
    store = openDeviceStore(name)
    deviceStores.set(name, store)
  }

  return store
}

export function openSignedInDeviceStore(app: string) {
  return deviceStore(app, signedIn())
}

async function roomDevice(session: CollabSession, app: string, user: string) {
  const store = await deviceStore(app, user)
  return (
    store && {
      store,
      doc: session.nodeId,
      title: () => session.title.value,
    }
  )
}

export function watchConversion(keys: string[], onTold: () => void) {
  return watchRooms(getRealtimeSocket(), keys, 'suite_collab_converted', onTold)
}

export function readSavedDocument(document: Pick<CollabSession, 'nodeId' | 'credentials'>) {
  return readSavedState(contentEndpoints(document, signedIn()).open)
}

export async function openCollabRoom({
  session,
  adapter,
  onThreadsChanged,
  onVersionRestored,
  watch,
}: {
  session: CollabSession
  adapter: CollabAdapter
  onThreadsChanged?: () => void
  onVersionRestored?: (restored: VersionRestored) => void
  watch?: (room: CollabRoom) => void
}): Promise<Opened> {
  const expectedUser = signedIn()
  const device = await roomDevice(session, adapter.app, expectedUser)
  const opened = await openRoom({
    endpoints: contentEndpoints(session, expectedUser),
    expectedUser,
    adapter,
    signedIn,
    device,
    socket: getRealtimeSocket(),
    threadsChanged: onThreadsChanged,
    versionRestored: onVersionRestored,
    watch,
  })
  if (opened.state === 'live' && session.onAccessRefresh) {
    const { room } = opened
    const stop = session.onAccessRefresh(({ state, role }) => {
      void room.refreshAccess(() => state === 'Active' && role >= 40)
    })
    const close = room.close.bind(room)
    room.close = async () => {
      stop()
      await close()
    }
  }
  return opened
}
