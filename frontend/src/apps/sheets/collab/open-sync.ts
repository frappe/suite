import type { WorkbookClient, WorkerPort } from '../core/client'
import type { DateOrder } from '../core/date-order'
import type { NewSyncOpened } from '../sync/editor/open'
import type { OpenedSync } from './sheet-sync'
import { openYjsSync, type OpenSyncOptions } from './yjs-sync'

export interface OpenSheetOptions extends OpenSyncOptions {
  newSheetOrder: DateOrder
  startEngine: (port: WorkerPort) => Promise<WorkbookClient>
  keepWaiting: () => Promise<boolean>
}

const movedKey = (node: string) => `sheets:moved:${node}`

function remember(node: string): void {
  try {
    localStorage.setItem(movedKey(node), '1')
  } catch {
    return
  }
}

function wasMoved(node: string): boolean {
  try {
    return localStorage.getItem(movedKey(node)) !== null
  } catch {
    return false
  }
}

export async function openSheetSync(options: OpenSheetOptions): Promise<OpenedSync> {
  const node = options.session.nodeId
  const { openNewSync } = await import('../sync/editor/start')
  const isMoved = wasMoved(node)
  let opened: NewSyncOpened
  try {
    opened = await openNewSync(options)
  } catch (error) {
    if (isMoved) throw error
    return openYjsSync(options).catch(() => Promise.reject(error))
  }
  if (opened.state === 'old') return openYjsSync(options)
  if (opened.state === 'live') remember(node)
  return opened
}
