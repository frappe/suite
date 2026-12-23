import { api, client } from '@/api'
import { versionAuthor, type DocumentSession, type DocumentVersion } from '@/apps/drive'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import type { ChangedCell } from '../sync/editor/sheetSync'
import { isOnNewSync } from '../sync/versionKind'
import { stampLabel } from './records'

export interface VersionPreview {
  version: DocumentVersion
  bytes: Uint8Array<ArrayBuffer>
  changes: ChangedCell[] | null
}

export async function fetchVersion(
  session: DocumentSession,
  seq: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const response = await session.credentials.fetch(session.versions.contentUrl(String(seq)))
  if (!response.ok) throw new Error(__('The version could not be read.'))
  return new Uint8Array(await response.arrayBuffer())
}

export async function readPreview(
  version: DocumentVersion,
  bytes: Uint8Array<ArrayBuffer>,
  current: Uint8Array | null,
): Promise<VersionPreview> {
  if (!isOnNewSync(bytes)) return { version, bytes, changes: null }
  const { changesIn } = await import('../sync/editor/versions')
  return { version, bytes, changes: current && (await changesIn(bytes, current)) }
}

export function nextStep(step: number | null, delta: 1 | -1, count: number): number | null {
  if (!count) return null
  if (step === null) return delta > 0 ? 0 : count - 1
  return (step + delta + count) % count
}

export async function copyFromVersion(
  session: DocumentSession,
  folder: string,
  title: string,
  version: number,
): Promise<{ name: string; title: string }> {
  const copy = await session.copy(folder, title)
  const made = { name: copy.name, title: copy.title }
  const { fillCopy } = await import('../sync/editor/versions')
  const filled = await fillCopy(session, copy.name, version).catch(() => 'unanswered' as const)
  if (filled === 'filled') return made
  await discardCopy(copy.name, typeof filled === 'object' ? filled.refused : undefined)
  return made
}

async function discardCopy(node: string, refused?: string): Promise<never> {
  await client
    .mutation(api.drive.nodes.trash, { node, state: 'Trashed' }, { silent: true })
    .catch(() => {})
  if (refused === 'old_version') {
    throw new Error(
      __(
        "This version can't be copied. It's from before the sheet moved to the new format, and it couldn't be converted.",
      ),
    )
  }
  throw new Error(__('The copy could not be made. Try again in a moment.'))
}

const KIND_LABELS = new Map<string, () => string>(
  Object.entries({
    auto: () => __('Automatic version'),
    named: () => __('Named version'),
    milestone: () => __('Milestone'),
  }),
)

export function versionTitle(version: DocumentVersion): string {
  return version.label || KIND_LABELS.get(version.kind)?.() || __('Version')
}

export function versionByline(version: DocumentVersion): string {
  return [stampLabel(version.creation), versionAuthor(version)].filter(Boolean).join(' · ')
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof TransportError && error.type !== 'NetworkError' && error.message
    ? error.message
    : fallback
}
