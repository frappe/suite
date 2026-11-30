import type { JSONContent } from '@tiptap/core'

import { driveNodeRoute, nodeContentUrl, type DriveNodeSummary } from '@/apps/drive'

export type DriveFile = Pick<DriveNodeSummary, 'name' | 'title' | 'kind' | 'mime'>

export function driveFileContent(file: DriveFile): JSONContent {
  const src = nodeContentUrl(file.name)
  const media = file.kind === 'file' ? file.mime?.split('/')[0] : undefined
  if (media === 'image') return { type: 'image', attrs: { src, alt: file.title } }
  if (media === 'video') return { type: 'video', attrs: { src, title: file.title } }
  const href = driveNodeRoute(file).path
  return { type: 'text', text: file.title, marks: [{ type: 'link', attrs: { href } }] }
}
