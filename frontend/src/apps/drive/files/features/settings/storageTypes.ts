import { fileTypeIcon, fileTypeTint, type FileType } from '@/apps/drive/files/internal/icons'

const STORAGE_FILE_TYPES = new Map<string, FileType>(
  Object.entries({
    Image: 'image',
    Video: 'video',
    Audio: 'audio',
    PDF: 'pdf',
    Archive: 'archive',
    Text: 'text',
    Code: 'code',
    'XML Data': 'code',
    Document: 'text',
    'Writer Document': 'doc',
    Spreadsheet: 'sheet',
    Sheet: 'sheet',
    Presentation: 'slides',
  }),
)

function storageFileType(type: string): FileType {
  return STORAGE_FILE_TYPES.get(type) ?? 'file'
}

export function storageTypeIcon(type: string): string {
  return fileTypeIcon(storageFileType(type))
}

export function storageTypeTint(type: string): string {
  return fileTypeTint(storageFileType(type))
}
