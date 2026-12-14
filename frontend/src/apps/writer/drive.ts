import type { UploadedMedia, UploadFunction } from 'frappe-ui/editor'
import { watch } from 'vue'

import { api, client, useUpload } from '@/api'
import type { CredentialGrouper } from '@/apps/drive'
import type { DriveFileUrl } from '@/apps/writer/extensions/drive-files'
import { randomId } from '@/platform/random-id'

export function embedUrl(node: string): string {
  return `/api/method/suite.writer.api.embed.get?id=${encodeURIComponent(node)}`
}

export function signedDriveFileUrl(
  credentials: Pick<CredentialGrouper, 'heldContext' | 'heldContextFor'>,
): DriveFileUrl {
  return async (node) => {
    const context = credentials.heldContextFor?.([node]) ?? credentials.heldContext
    return (await client.query(api.drive.nodes.contentUrl, { node }, { context })).url
  }
}

export async function uploadMedia(
  document: string,
  file: File,
  { signal, onProgress }: Parameters<UploadFunction>[1] = {},
): Promise<UploadedMedia> {
  const upload = useUpload(api.drive.uploads.transfer, { silent: true })
  const cancel = () => upload.cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const stopProgress = watch(
    () => upload.progress,
    (percent) => {
      if (percent === null) return
      onProgress?.({ loaded: (file.size * percent) / 100, total: file.size, percent })
    },
  )
  try {
    const node = await upload.run({
      parent_node: document,
      file,
      filename: `${document} embed ${randomId().slice(0, 8)} -${file.name}`,
    })
    return { file_url: embedUrl(node.name) }
  } finally {
    stopProgress()
    signal?.removeEventListener('abort', cancel)
  }
}

export async function purgeNodes(nodes: readonly string[]): Promise<void> {
  if (!nodes.length) return
  const trashed = await client.mutation(api.drive.nodes.batch, {
    nodes: [...nodes],
    patch: { state: 'Trashed' },
  })
  if (trashed.ok.length) await client.mutation(api.drive.nodes.purgeBatch, { nodes: trashed.ok })
}
