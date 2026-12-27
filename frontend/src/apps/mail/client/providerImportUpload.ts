import { api, client } from '@/api'
import { isTransientStatus, MIN_SERVER_ERROR_STATUS, TransportError } from '@/platform/transport'

const CHUNK_BYTES = 8 * 1024 * 1024
const RESENDS = 2
const RESEND_DELAY_MS = 1000
const LONGEST_WAIT_MS = 30_000

export async function uploadArchive(
  file: File,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<string> {
  const opened = await client.mutation(
    api.mail.providerImports.uploads.create,
    { filename: file.name, size: file.size },
    { silent: true, signal },
  )
  for (let offset = 0; offset < file.size;) {
    const chunk = file.slice(offset, offset + CHUNK_BYTES)
    const received = await sendChunk(opened.upload_id, offset, chunk, signal)
    if (received <= offset) throw new TypeError('Invalid upload progress')
    offset = received
    onProgress(Math.floor((offset / file.size) * 100))
  }
  signal.throwIfAborted()
  return opened.upload_id
}

async function sendChunk(uploadId: string, offset: number, chunk: Blob, signal: AbortSignal) {
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted()
    try {
      const sent = await client.mutation(
        api.mail.providerImports.uploads.chunk,
        { upload_id: uploadId, offset, chunk },
        { silent: true, signal },
      )
      return sent.received
    } catch (error) {
      if (attempt >= RESENDS || !isLostInTransit(error) || signal.aborted) throw error
      const delay = error.retryAfterMs ?? RESEND_DELAY_MS * (attempt + 1)
      if (delay > LONGEST_WAIT_MS) throw error
      await wait(delay, signal)
    }
  }
}

function isLostInTransit(error: unknown): error is TransportError {
  if (!(error instanceof TransportError)) return false
  return (
    error.status === 0 || error.status >= MIN_SERVER_ERROR_STATUS || isTransientStatus(error.status)
  )
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const waited = new AbortController()
    const timer = setTimeout(() => {
      waited.abort()
      resolve()
    }, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true, signal: waited.signal },
    )
  })
}
