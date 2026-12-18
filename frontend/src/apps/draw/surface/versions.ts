import * as Y from 'yjs'

import { readStoredState } from '@/apps/drive'

import { parseScene, type Scene } from '../canvas/selection'
import { convertLegacy } from '../collab/conversion'
import { readScene } from '../collab/scene'

const LIVE_SCHEMA = 'draw-document/2'
const LIVE_CODEC = 'yjs1'
const OLD_SCHEMA = 'drawing/1'

export type VersionBody = { state: Uint8Array } | { oldScene: unknown }

export type VersionState = { state: Uint8Array } | { refused: 'too_large' | 'unreadable' }

function isFieldRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function field(value: unknown, key: string): unknown {
  return isFieldRecord(value) && key in value ? value[key] : undefined
}

export async function readVersionBody(bytes: Uint8Array): Promise<VersionBody> {
  const version: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  const schema = field(version, 'schema')
  if (schema === OLD_SCHEMA) return { oldScene: field(version, 'content') }

  const state = field(version, 'state')
  if (schema !== LIVE_SCHEMA || field(version, 'codec') !== LIVE_CODEC || typeof state !== 'string')
    throw new Error('This version cannot be read.')

  return { state: await readStoredState(state) }
}

export function versionScene(body: VersionBody): Scene {
  if (!('state' in body)) return parseScene(body.oldScene)

  const doc = new Y.Doc()
  try {
    Y.applyUpdate(doc, body.state)
    return parseScene(readScene(doc))
  } finally {
    doc.destroy()
  }
}

export function versionState(body: VersionBody, maxState: number): VersionState {
  if ('state' in body) {
    return body.state.length > maxState ? { refused: 'too_large' } : { state: body.state }
  }

  const converted = convertLegacy({ scene: body.oldScene }, maxState)
  if (converted.kind === 'converted') return { state: converted.state }
  return { refused: converted.reason === 'too_large' ? 'too_large' : 'unreadable' }
}
