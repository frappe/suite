import type { DriveListingType, DriveNode } from '@/apps/drive/client/types'

type IconNode = Pick<DriveNode, 'kind' | 'title' | 'mime' | 'content_doctype'>

export interface TypeFilterOption {
  value: DriveListingType
  label: string
  noun: string
  sample: IconNode
}

const fileOf = (title: string, mime: string): IconNode => ({
  kind: 'file',
  title,
  mime,
  content_doctype: null,
})
const documentOf = (contentDoctype: string): IconNode => ({
  kind: 'document',
  title: contentDoctype,
  mime: null,
  content_doctype: contentDoctype,
})

const OPTIONS = new Map<DriveListingType, Omit<TypeFilterOption, 'value'>>([
  [
    'folder',
    {
      label: 'Folders',
      noun: 'folders',
      sample: { kind: 'folder', title: 'Folder', mime: null, content_doctype: null },
    },
  ],
  ['document', { label: 'Documents', noun: 'documents', sample: documentOf('Writer Document') }],
  ['spreadsheet', { label: 'Spreadsheets', noun: 'spreadsheets', sample: documentOf('Sheet') }],
  [
    'presentation',
    {
      label: 'Presentations',
      noun: 'presentations',
      sample: documentOf('Presentation'),
    },
  ],
  ['pdf', { label: 'PDFs', noun: 'PDFs', sample: fileOf('file.pdf', 'application/pdf') }],
  ['image', { label: 'Images', noun: 'images', sample: fileOf('image.png', 'image/png') }],
  ['video', { label: 'Videos', noun: 'videos', sample: fileOf('video.mp4', 'video/mp4') }],
  ['audio', { label: 'Audio', noun: 'audio files', sample: fileOf('audio.mp3', 'audio/mpeg') }],
])

const ALL = [...OPTIONS].map(([value, option]) => ({
  value,
  ...option,
}))

export function offeredTypes({ folders }: { folders: boolean }): TypeFilterOption[] {
  return folders ? ALL : ALL.filter((option) => option.value !== 'folder')
}

export function documentDoctypeOf(type: DriveListingType): string | null {
  const sample = OPTIONS.get(type)?.sample
  return sample?.kind === 'document' ? sample.content_doctype : null
}

export function typesFromQuery(
  raw: unknown,
  offered: readonly TypeFilterOption[],
): TypeFilterOption[] {
  if (typeof raw !== 'string') return []
  const named = new Set(raw.split(','))
  return offered.filter((option) => named.has(option.value))
}

export function typeQuery(types: readonly Pick<TypeFilterOption, 'value'>[]): string | undefined {
  return types.length ? types.map((option) => option.value).join(',') : undefined
}

export function typeSummary(types: readonly TypeFilterOption[]): string | null {
  if (!types.length) return null
  return types.length === 1 ? types[0].label : `${types.length} types`
}

export function typeNouns(types: readonly TypeFilterOption[]): string {
  const nouns = types.map((option) => option.noun)
  return nouns.length > 1 ? `${nouns.slice(0, -1).join(', ')} or ${nouns.at(-1)}` : nouns.join('')
}
