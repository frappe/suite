import { loadEngine } from './load-engine'
import { bytesIn, createWorkerHost } from './worker.js'

if (
  typeof DedicatedWorkerGlobalScope !== 'undefined' &&
  self instanceof DedicatedWorkerGlobalScope
) {
  const scope = self
  const host = createWorkerHost()
  const ready = loadEngine()

  scope.onmessage = (event: MessageEvent<unknown>) => {
    void ready.then(
      () => {
        const response = host.handle(event.data)
        scope.postMessage(response, bytesIn(response))
      },
      (e: unknown) => {
        const data = event.data
        const reqId = data && typeof data === 'object' && 'reqId' in data ? data.reqId : undefined
        scope.postMessage({
          reqId: typeof reqId === 'number' ? reqId : -1,
          error: { message: `wasm failed to load: ${e instanceof Error ? e.message : String(e)}` },
        })
      },
    )
  }
}
