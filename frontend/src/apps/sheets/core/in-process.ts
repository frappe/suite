import { createWorkbookClient, type WorkbookClient } from './client'
import { createWorkerHost } from './worker'

export function inProcessClient(bytes: Uint8Array | null): Promise<WorkbookClient> {
  const host = createWorkerHost()
  interface InProcessPort {
    onmessage: ((event: { data: unknown }) => void) | null
    postMessage(message: unknown): void
  }
  const port: InProcessPort = {
    onmessage: null,
    postMessage(message: unknown) {
      setTimeout(() => port.onmessage?.({ data: host.handle(structuredClone(message)) }), 0)
    },
  }
  return createWorkbookClient({ port, snapshotBytes: bytes })
}
