import type { Selection } from '../../collab/selection'
import type { OpenedSync } from '../../collab/sheet-sync'
import type { WorkbookClient, WorkerPort } from '../../core/client'
import type { DateOrder } from '../../core/date-order'
import type { PageHost } from '../session/page'
import { EditorSync, type PreparedRestore } from './editorSync'
import type { FromWorker, ToWorker } from './messages'
import type { EditorStores } from './storeEdits'

export interface WorkerLink {
  post(message: ToWorker, transfer?: Transferable[]): void
  listen(heard: (message: FromWorker) => void): void
  close(): void
}

export interface OpenEditorOptions {
  host: PageHost
  link: WorkerLink
  stores: EditorStores
  getSelection: () => Selection | null
  newSheetOrder: DateOrder
  startEngine: (port: WorkerPort) => Promise<WorkbookClient>
  keepWaiting: () => Promise<boolean>
  retryMs?: number
  prepareRestore: (version: number) => Promise<PreparedRestore>
  version?: Uint8Array<ArrayBuffer>
}

export class OpenRefused extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly reason: string | null,
  ) {
    super(message)
    this.name = 'OpenRefused'
  }
}

type Opened = Extract<FromWorker, { kind: 'opened' | 'notOpened' }>

const FIRST_TRIES = 3
const RETRY_MS = 2000

const isLost = (error: unknown) =>
  error instanceof OpenRefused && (error.status === 403 || error.status === 404)

const isTransient = (error: unknown) =>
  error instanceof OpenRefused && (error.status === null || error.status >= 500)

export type NewSyncOpened = OpenedSync | { state: 'old' }

export async function openEditorSync(options: OpenEditorOptions): Promise<NewSyncOpened> {
  const { host, link, stores, getSelection, newSheetOrder, startEngine, keepWaiting } = options
  const { prepareRestore, version, retryMs = RETRY_MS } = options
  const early: FromWorker[] = []
  let sync: EditorSync | null = null
  let asked = { resolve(_opened: Opened) {}, reject(_error: Error) {} }
  const port: WorkerPort = {
    onmessage: null,
    postMessage: (message) => link.post({ kind: 'client', message }),
    terminate: version ? () => link.close() : undefined,
  }

  const answer = async ({ n, request }: Extract<FromWorker, { kind: 'request' }>) => {
    const answered = await host.request(request).catch(() => null)
    link.post({ kind: 'answer', n, answer: answered })
  }

  link.listen((message) => {
    if (message.kind === 'request') void answer(message)
    else if (message.kind === 'rooms') host.joinRooms(message.rooms)
    else if (message.kind === 'client')
      port.onmessage?.(new MessageEvent('message', { data: message.message }))
    else if (message.kind === 'opened' || message.kind === 'notOpened') asked.resolve(message)
    else if (message.kind === 'failed')
      asked.reject(new OpenRefused(message.message, message.status, message.reason))
    else if (message.kind === 'closed') link.close()
    else if (sync) sync.heard(message)
    else if (message.kind === 'crashed') asked.reject(new Error(message.message))
    else early.push(message)
  })

  const ask = (): Promise<Opened> => {
    const { node, user } = host
    link.post(
      version
        ? { kind: 'openVersion', bytes: version }
        : { kind: 'open', host: { node, user }, newSheetOrder },
    )
    return new Promise((resolve, reject) => (asked = { resolve, reject }))
  }
  const askFirst = async (): Promise<Opened> => {
    for (let tries = 1; ; tries++) {
      try {
        return await ask()
      } catch (error) {
        if (!isTransient(error) || tries === FIRST_TRIES) throw error
        await new Promise((resolve) => setTimeout(resolve, retryMs))
      }
    }
  }
  const askAgain = (): Promise<Opened> =>
    ask().catch((error: unknown) => {
      if (!(error instanceof OpenRefused) || isLost(error)) throw error
      return { kind: 'notOpened', state: 'preparing' }
    })
  const leave = () => {
    host.close()
    link.close()
  }

  let opened: Opened
  try {
    opened = await askFirst()
    while (opened.kind === 'notOpened' && opened.state === 'preparing' && (await keepWaiting()))
      opened = await askAgain()
  } catch (error) {
    leave()
    throw error
  }
  if (opened.kind === 'notOpened') {
    leave()
    if (opened.state === 'old') return { state: 'old' }
    if (opened.state === 'unmoved') return { state: 'unmoved' }
    return { state: opened.state === 'failed' ? 'failed' : 'disabled' }
  }

  const client = await startEngine(port)
  host.listen((event) => link.post({ kind: 'heard', event }))
  const { shown, status } = opened
  const { post } = link
  const { presence, close } = host
  const crashed = (reason: string) => port.onerror?.(new ErrorEvent('error', { message: reason }))
  const page = { crashed, client, stores, getSelection, post, presence, close, prepareRestore }
  sync = new EditorSync({ ...page, shown, status })
  for (const message of early) sync.heard(message)
  return { state: 'live', sync }
}
