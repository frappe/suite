import type { WorkbookClient, WorkerPort } from '../core/client'
import type { DateOrder } from '../core/date-order'
import type { OpenedSync } from './sheet-sync'
import { openYjsSync, type OpenSyncOptions } from './yjs-sync'

export interface OpenSheetOptions extends OpenSyncOptions {
  newSheetOrder: DateOrder
  startEngine: (port: WorkerPort) => Promise<WorkbookClient>
  keepWaiting: () => Promise<boolean>
}

const movedKey = (node: string) => `sheets:moved:${node}`

function isMoved(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'reason' in error && error.reason === 'moved'
}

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
  try {
    return await openYjsSync(options)
  } catch (error) {
    if (isMoved(error)) remember(node)
    else if (navigator.onLine || !wasMoved(node)) throw error
  }
  const { openNewSync } = await import('../sync/editor/start')
  return openNewSync(options)
}
