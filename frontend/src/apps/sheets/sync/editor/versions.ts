import { api as driveApi, client as driveClient } from '@/api'
import type { CollabSession } from '@/platform/collab'
import { getCookieSessionUser } from '@/platform/session'
import { createTransport, TransportError, type Operation } from '@/platform/transport'

import { api } from '../../client/api'
import type { ChangedCell } from '../../collab/changes'
import type { GlueStores } from '../../collab/stores'
import type { WorkbookClient, WorkerPort } from '../../core/client'
import { EditorSync, type ReadyVersion } from './editorSync'
import type { FromWorker } from './messages'
import type { WorkerLink } from './open'
import { isEditorStores, spawn } from './start'
import { isRecord } from './values'

type Answer<Kind extends FromWorker['kind']> = Extract<FromWorker, { kind: Kind }>
type Bytes = Uint8Array<ArrayBuffer>

const PREPARE_MS = 1500
const PREPARE_TRIES = 20

function answerOf<Kind extends FromWorker['kind']>(
  link: WorkerLink,
  kind: Kind,
  ask: () => void,
): Promise<Answer<Kind>> {
  return new Promise((resolve, reject) => {
    const isWanted = (message: FromWorker): message is Answer<Kind> => message.kind === kind
    link.listen((message) => {
      if (isWanted(message)) resolve(message)
      else if (message.kind === 'failed' || message.kind === 'crashed')
        reject(new Error(message.message))
    })
    ask()
  })
}

export async function changesIn(bytes: Bytes, now: Uint8Array): Promise<ChangedCell[]> {
  const link = spawn()
  try {
    const ask = () => link.post({ kind: 'compare', bytes, now: new Uint8Array(now) })
    return (await answerOf(link, 'compared', ask)).cells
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
  const link = spawn()
  const opened = answerOf(link, 'opened', () => link.post({ kind: 'openVersion', bytes }))
  const { shown, status } = await opened.catch((error: unknown) => {
    link.close()
    throw error
  })
  let sync: EditorSync | null = null
  const port: WorkerPort = {
    onmessage: null,
    postMessage: (message) => link.post({ kind: 'client', message }),
    terminate: () => link.close(),
  }
  link.listen((message) => {
    if (message.kind === 'client')
      port.onmessage?.(new MessageEvent('message', { data: message.message }))
    else sync?.heard(message)
  })
  const client = await startEngine(port)
  const alone = { peers: [], ownPid: 0, ownArrival: null, select() {}, onChange: () => () => {} }
  sync = new EditorSync({
    client,
    stores,
    shown,
    status,
    presence: alone,
    getSelection: () => null,
    readyVersion: () => Promise.resolve({ refused: 'failed' }),
    post: link.post,
    close() {},
    crashed: (reason) => port.onerror?.(new ErrorEvent('error', { message: reason })),
  })
  return { isDayFirst: sync.isDayFirst }
}

type Page = Pick<CollabSession, 'nodeId' | 'credentials'>

async function ask(
  { credentials }: Page,
  operation: Operation,
  input: Record<string, string>,
): Promise<Record<string, unknown> | null> {
  const transport = createTransport({ fetch: (url, init) => credentials.fetch(String(url), init) })
  const options = { headers: { 'X-Expected-User': getCookieSessionUser() ?? 'Guest' } }
  const { status, bytes } = await transport.requestBytes(operation, input, options)
  const answer: unknown = JSON.parse(new TextDecoder().decode(bytes))
  return status === 200 && isRecord(answer) ? answer : null
}

function isOffline(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (error instanceof TransportError && error.type === 'NetworkError') ||
    globalThis.navigator?.onLine === false
  )
}

async function preparedRev(page: Page, version: number): Promise<number | null> {
  const input = { node: page.nodeId, seq: String(version) }
  for (let tries = 0; tries < PREPARE_TRIES; tries++) {
    const answer = await ask(page, api.sync.prepareVersion, input)
    if (!answer) throw new Error('The server refused the version')
    if (typeof answer.rev === 'number') return answer.rev
    await new Promise((resolve) => setTimeout(resolve, PREPARE_MS))
  }
  return null
}

export async function readyVersion(page: Page, version: number): Promise<ReadyVersion> {
  try {
    const rev = await preparedRev(page, version)
    if (rev === null) return { refused: 'preparing' }
    const keep = { node: page.nodeId, kind: 'auto' as const }
    await driveClient.mutation(driveApi.drive.versions.create, keep, { silent: true })
    return { rev }
  } catch (error) {
    return { refused: isOffline(error) ? 'offline' : 'failed' }
  }
}

export async function fillCopy(page: Page, copy: string, version: number): Promise<void> {
  const input = { node: copy, source: page.nodeId, seq: String(version) }
  if (!(await ask(page, api.sync.startFromVersion, input)))
    throw new Error('The server refused the copy')
}
