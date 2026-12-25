import { loadEngine } from '../../core/load-engine'
import { openSheet } from '../session/session'
import { SyncHost } from './host'
import type { ToWorker } from './messages'

if (
  typeof DedicatedWorkerGlobalScope !== 'undefined' &&
  self instanceof DedicatedWorkerGlobalScope
) {
  const scope = self
  const host = new SyncHost(
    (message, transfer = []) => scope.postMessage(message, transfer),
    openSheet,
  )
  const ready = loadEngine()
  scope.onmessage = (event: MessageEvent<ToWorker>) => {
    ready
      .then(() => host.handle(event.data))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        scope.postMessage({ kind: 'crashed', message })
      })
  }
}
