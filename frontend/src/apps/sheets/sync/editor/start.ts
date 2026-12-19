import type { OpenSheetOptions } from '../../collab/open-sync'
import { pageHost } from '../session/page'
import type { GlueStores } from './glueStores'
import type { FromWorker } from './messages'
import { openEditorSync, type NewSyncOpened, type WorkerLink } from './open'
import type { EditorStores } from './storeEdits'

export function spawn(): WorkerLink {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  return {
    post: (message, transfer = []) => worker.postMessage(message, transfer),
    listen(heard) {
      worker.onmessage = (event: MessageEvent<FromWorker>) => heard(event.data)
      worker.onerror = ({ message }) =>
        heard({ kind: 'crashed', message: message || 'The worker stopped' })
    },
    close: () => worker.terminate(),
  }
}

export function isEditorStores(stores: GlueStores): stores is EditorStores {
  return !!stores.formats && 'trackWrites' in stores.formats
}

export async function openNewSync({
  session,
  stores,
  ...options
}: OpenSheetOptions): Promise<NewSyncOpened> {
  if (!isEditorStores(stores)) throw new TypeError('The editor has no formats')
  const host = pageHost(session)
  const prepareRestore = async (version: number) =>
    (await import('./versions')).prepareRestore(session, version)
  const opened = await openEditorSync({ ...options, stores, host, link: spawn(), prepareRestore })
  if (opened.state === 'live' && session.onAccessRefresh) {
    const { sync } = opened
    const stop = session.onAccessRefresh(() => void sync.regainAccess(() => true))
    const close = sync.close.bind(sync)
    sync.close = async () => {
      stop()
      await close()
    }
  }
  return opened
}
