import * as Y from 'yjs'

import { api, client } from '@/api'
import { versionAuthor, type DocumentSession, type DocumentVersion } from '@/apps/drive'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { changedCells, type ChangedCell } from '../collab/changes'
import { readStoredVersion, writeVersionToCopy } from '../collab/restore'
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
  if (isOnNewSync(bytes)) {
    const { changesIn } = await import('../sync/editor/versions')
    return { version, bytes, changes: current && (await changesIn(bytes, current)) }
  }
  const stored = await readStoredVersion(bytes)
  if (!stored) throw new Error(__("This version can't be shown."))
  const isComparable = current && !isSavedCopy(current) && 'state' in stored
  const changes = isComparable ? listChanges(stored.state, current) : null
  return { version, bytes, changes }
}

const SAVED_COPY_START = new TextEncoder().encode('{"head":')

function isSavedCopy(state: Uint8Array): boolean {
  return SAVED_COPY_START.every((byte, i) => state[i] === byte)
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
  version: number,
  write: typeof writeVersionToCopy = writeVersionToCopy,
): Promise<{ name: string; title: string }> {
  const isNew = isOnNewSync(bytes)
  const stored = isNew ? null : await readStoredVersion(bytes)
  const state = stored && 'state' in stored ? stored.state : null
  if (!isNew && !state) {
    throw new Error(
      __("This version is from before editing together, so a copy can't be made from it."),
    )
  }
  const copy = await session.copy(folder, title)
  const made = { name: copy.name, title: copy.title }
  const { fillCopy } = await import('../sync/editor/versions')
  const filled = await fillCopy(session, copy.name, version).catch(() => 'unanswered' as const)
  if (filled === 'filled') return made
  if (typeof filled === 'object') await discardCopy(copy.name, filled.refused)
  const target = {
    nodeId: copy.name,
    credentials: session.credentials,
    title: { value: copy.title },
  }
  const isWritten = state !== null && (await write(target, state).catch(() => false))
  if (!isWritten) await discardCopy(copy.name)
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
