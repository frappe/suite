import { api as driveApi, client as driveClient } from '@/api'
import type { CollabSession } from '@/platform/collab'
import { TransportError } from '@/platform/transport'

import type { ChangedCell } from '../../collab/changes'
import type { WorkbookClient, WorkerPort } from '../../core/client'
import { syncRequester, type PageHost } from '../session/page'
import type { SyncRequest } from '../session/types'
import type { PreparedRestore } from './editorSync'
import type { GlueStores } from './glueStores'
import { openEditorSync } from './open'
import { isEditorStores, spawn } from './start'
import { isRecord } from './values'

type Bytes = Uint8Array<ArrayBuffer>
type Page = Pick<CollabSession, 'nodeId' | 'credentials'>

export const PREPARE_MS = 1500
export const PREPARE_TRIES = 20

const VERSION_HOST: PageHost = {
  node: '',
  user: '',
  request: () => Promise.reject(new Error('A version has no server')),
  joinRooms() {},
  presence: {
    peers: [],
    ownPid: 0,
    ownArrival: null,
    select() {},
    type() {},
    view() {},
    follow() {},
    onChange: () => () => {},
  },
  listen: () => () => {},
  close() {},
}

export async function changesIn(bytes: Bytes, now: Uint8Array): Promise<ChangedCell[]> {
  const link = spawn()
  try {
    return await new Promise((resolve, reject) => {
      link.listen((message) => {
        if (message.kind === 'compared') resolve(message.cells)
        else if (message.kind === 'failed' || message.kind === 'crashed')
          reject(new Error(message.message))
      })
      link.post({ kind: 'compare', bytes, now: new Uint8Array(now) })
    })
  } finally {
    link.close()
  }
}

export async function showVersion(
  bytes: Bytes,
  stores: GlueStores,
  startEngine: (port: WorkerPort) => Promise<WorkbookClient>,
): Promise<{ isDayFirst: boolean }> {
  if (!isEditorStores(stores)) throw new TypeError('The editor has no formats')
  const opened = await openEditorSync({
    host: VERSION_HOST,
    link: spawn(),
    stores,
    version: bytes,
    getSelection: () => null,
    newSheetOrder: 'dmy',
    startEngine,
    keepWaiting: () => Promise.resolve(false),
    prepareRestore: () => Promise.resolve({ refused: 'failed' }),
  })
  if (opened.state !== 'live') throw new Error('The version could not be opened')
  return { isDayFirst: opened.sync.isDayFirst }
}

async function ask(
  page: Page,
  request: SyncRequest,
): Promise<{ isOk: boolean; answer: Record<string, unknown> }> {
  const { status, bytes } = await syncRequester(page)(request)
  const answer: unknown = JSON.parse(new TextDecoder().decode(bytes))
  return { isOk: status === 200 && isRecord(answer), answer: isRecord(answer) ? answer : {} }
}

function isOffline(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof TransportError && error.type === 'NetworkError') ||
    globalThis.navigator?.onLine === false
  )
}

type Ready = { rev: number; label?: string } | { refused: 'preparing' | 'old' }

async function prepared(page: Page, seq: number): Promise<Ready> {
  for (let tries = 0; tries < PREPARE_TRIES; tries++) {
    const { isOk, answer } = await ask(page, { address: 'version', seq })
    if (!isOk && answer.collab === 'old_version') return { refused: 'old' }
    if (!isOk) throw new Error('The server refused the version')
    const label = typeof answer.label === 'string' ? answer.label : undefined
    if (typeof answer.rev === 'number') return { rev: answer.rev, label }
    await new Promise((resolve) => setTimeout(resolve, PREPARE_MS))
  }
  return { refused: 'preparing' }
}

export async function prepareRestore(page: Page, version: number): Promise<PreparedRestore> {
  try {
    const ready = await prepared(page, version)
    if ('refused' in ready) return ready
    const keep = { node: page.nodeId, kind: 'milestone' as const, label: ready.label }
    await driveClient.mutation(driveApi.drive.versions.create, keep, { silent: true })
    return { rev: ready.rev }
  } catch (error) {
    return { refused: isOffline(error) ? 'offline' : 'failed' }
  }
}

export type CopyFill = 'filled' | 'old-sync' | { refused: string }

export async function fillCopy(page: Page, copy: string, version: number): Promise<CopyFill> {
  const request: SyncRequest = { address: 'copyVersion', source: page.nodeId, seq: version }
  const { isOk, answer } = await ask({ ...page, nodeId: copy }, request)
  if (isOk) return 'filled'
  if (answer.collab === 'old') return 'old-sync'
  return { refused: typeof answer.collab === 'string' ? answer.collab : 'failed' }
}
