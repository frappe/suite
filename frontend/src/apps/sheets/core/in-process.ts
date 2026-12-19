import { createWorkbookClient, type WorkbookClient } from './client'
import { createWorkerHost } from './worker'

interface InProcessPort {
  onmessage: ((event: { data: unknown }) => void) | null
  postMessage(message: unknown): void
}

export function inProcessPort(): InProcessPort {
  const host = createWorkerHost()
  const port: InProcessPort = {
    onmessage: null,
    postMessage(message: unknown) {
      setTimeout(() => port.onmessage?.({ data: host.handle(structuredClone(message)) }), 0)
    },
  }
  return port
}

export function inProcessClient(bytes: Uint8Array | null): Promise<WorkbookClient> {
  return createWorkbookClient({ port: inProcessPort(), snapshotBytes: bytes })
}
