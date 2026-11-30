import { inject } from 'vue'

import type { DriveNode } from '@/apps/drive/client/types'
import { DOCUMENT_TYPES_KEY, type DocumentTypeDefinition } from '@/platform/contracts'

import { titleExtension } from './filename'
import { previewKind, type TextLanguage } from './previewKind'

import './icons.css'

export type FileType =
  | 'folder'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'draw'
  | 'pdf'
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'csv'
  | 'code'
  | 'archive'
  | 'file'
  | 'link'

type TypedNode = Pick<DriveNode, 'kind' | 'title' | 'mime' | 'content_doctype'>

interface StoredFile {
  type: FileType
  label: string
}

const CONTENT_TYPES = new Map<string, FileType>(
  Object.entries({
    'Writer Document': 'doc',
    Sheet: 'sheet',
    Spreadsheet: 'sheet',
    Presentation: 'slides',
    Drawing: 'draw',
  }),
)

const TINTS: Record<FileType, string> = {
  folder: 'text-ink-gray-6',
  doc: 'text-ink-blue-6',
  sheet: 'text-ink-green-6',
  slides: 'text-ink-orange-6',
  draw: 'text-ink-pink-6',
  pdf: 'text-ink-red-6',
  image: 'text-ink-violet-6',
  video: 'text-ink-pink-6',
  audio: 'text-ink-cyan-6',
  text: 'text-ink-gray-6',
  csv: 'text-ink-gray-6',
  code: 'text-ink-gray-6',
  archive: 'text-ink-gray-6',
  file: 'text-ink-gray-6',
  link: 'text-ink-gray-6',
}

const TEXT_TYPES: Record<TextLanguage, StoredFile> = {
  html: { label: 'HTML', type: 'code' },
  markdown: { label: 'Markdown', type: 'text' },
  javascript: { label: 'JavaScript', type: 'code' },
  typescript: { label: 'TypeScript', type: 'code' },
  json: { label: 'JSON', type: 'code' },
  css: { label: 'CSS', type: 'code' },
  scss: { label: 'SCSS', type: 'code' },
  python: { label: 'Python', type: 'code' },
  sql: { label: 'SQL', type: 'code' },
  xml: { label: 'XML', type: 'code' },
  yaml: { label: 'YAML', type: 'code' },
  plain: { label: 'Text', type: 'text' },
}

function storedFile({ title, mime }: TypedNode): StoredFile {
  const type = (mime ?? '').toLowerCase()
  const preview = previewKind({ title, mime, hasPreview: false })
  if (preview.kind === 'image') return { label: 'Image', type: 'image' }
  if (preview.kind === 'video') return { label: 'Video', type: 'video' }
  if (preview.kind === 'audio') return { label: 'Audio', type: 'audio' }
  if (preview.kind === 'pdf') return { label: 'PDF', type: 'pdf' }
  if (preview.kind === 'text') {
    const extension = titleExtension(title)?.toLowerCase()
    if (extension === 'csv' || type === 'text/csv') return { label: 'CSV', type: 'csv' }
    if (extension === 'tsv' || type === 'text/tab-separated-values')
      return { label: 'TSV', type: 'csv' }
    return TEXT_TYPES[preview.language]
  }
  if (type === 'application/zip') return { label: 'ZIP', type: 'archive' }
  if (type.includes('zip') || type.includes('compressed'))
    return { label: 'Archive', type: 'archive' }
  return { label: 'File', type: 'file' }
}

export function fileType(node: TypedNode): FileType {
  if (node.kind === 'folder') return 'folder'
  if (node.kind === 'link') return 'link'
  if (node.kind === 'document') return CONTENT_TYPES.get(node.content_doctype ?? '') ?? 'file'
  return storedFile(node).type
}

export function fileTypeIcon(type: FileType): string {
  return `file-icon-${type}`
}

export function fileTypeTint(type: FileType): string {
  return TINTS[type]
}

export function nodeIcon(node: TypedNode): string {
  return fileTypeIcon(fileType(node))
}

export function nodeIconTint(node: TypedNode): string {
  return fileTypeTint(fileType(node))
}

export function documentIcon(contentDoctype: string) {
  const type = CONTENT_TYPES.get(contentDoctype) ?? 'file'
  return [fileTypeIcon(type), fileTypeTint(type)]
}

function nodeTypeLabel(node: TypedNode, documentTypes: readonly DocumentTypeDefinition[]): string {
  if (node.kind === 'folder') return 'Folder'
  if (node.kind === 'link') return 'Link'
  if (node.kind === 'document') {
    const type = fileType(node)
    const definition = documentTypes.find(
      (candidate) => CONTENT_TYPES.get(candidate.contentDoctype) === type,
    )
    return definition?.newLabel() ?? node.content_doctype ?? 'Document'
  }
  return storedFile(node).label
}

export function useNodeTypeLabel(): (node: TypedNode) => string {
  const documentTypes = inject(DOCUMENT_TYPES_KEY, [])
  return (node) => nodeTypeLabel(node, documentTypes)
}
