import * as Y from 'yjs'

import { api, client } from '@/api'
import { versionAuthor, type DocumentSession, type DocumentVersion } from '@/apps/drive'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { changedCells, type ChangedCell } from '../collab/changes'
import { readStoredVersion, writeVersionToCopy } from '../collab/restore'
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
  const stored = await readStoredVersion(bytes)
  if (!stored) throw new Error(__("This version can't be shown."))
  const changes = current && 'state' in stored ? listChanges(stored.state, current) : null
  return { version, bytes, changes }
}

function listChanges(versionState: Uint8Array, currentState: Uint8Array): ChangedCell[] {
  const version = new Y.Doc()
  const current = new Y.Doc()
  try {
    Y.applyUpdate(version, versionState)
    Y.applyUpdate(current, currentState)
    return changedCells(version, current)
  } finally {
    version.destroy()
    current.destroy()
  }
}

export function nextStep(step: number | null, delta: 1 | -1, count: number): number | null {
  if (!count) return null
  if (step === null) return delta > 0 ? 0 : count - 1
  return (step + delta + count) % count
}

export async function copyFromVersion(
  session: DocumentSession,
  folder: string,
  bytes: Uint8Array,
  title: string,
  write: typeof writeVersionToCopy = writeVersionToCopy,
): Promise<{ name: string; title: string }> {
  const stored = await readStoredVersion(bytes)
  if (!stored || !('state' in stored)) {
    throw new Error(
      __("This version is from before editing together, so a copy can't be made from it."),
    )
  }
  const copy = await session.copy(folder, title)
  const target = {
    nodeId: copy.name,
    credentials: session.credentials,
    title: { value: copy.title },
  }
  const isWritten = await write(target, stored.state).catch(() => false)
  if (!isWritten) {
    await client
      .mutation(api.drive.nodes.trash, { node: copy.name, state: 'Trashed' }, { silent: true })
      .catch(() => {})
    throw new Error(__('The copy could not be made. Try again in a moment.'))
  }
  return { name: copy.name, title: copy.title }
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
