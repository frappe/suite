import { gunzipSync } from 'node:zlib'

import type { WorkbookClient } from '../core/client'
import { inProcessClient } from '../core/in-process'
import type { SavedCopy } from './copy'
import { openFast } from './fastFile'
import { openParts, unpacked } from './nextCopy'
import type { Change } from './steps'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

export interface Asked {
  revs: number[]
  fast?: true
}

export interface AskedSheet {
  copy: SavedCopy
  changes: Change[]
  open(): SharedWorkbook
}

function openedFast({ head }: SavedCopy, fast: Uint8Array | undefined) {
  if (!fast) return null
  try {
    return openFast(head, gunzipSync(fast), APPLY_VERSION)
  } catch {
    return null
  }
}

export function askedSheet({ revs, fast }: Asked, parts: readonly Uint8Array[]): AskedSheet {
  const fastFile = fast ? parts.at(-1) : undefined
  const { copy, changes, oldCopy } = openParts(fastFile ? parts.slice(0, -1) : parts, revs.length)
  return {
    copy,
    changes: changes.map(unpacked),
    open: () => new SharedWorkbook(openedFast(copy, fastFile) ?? copy, oldCopy),
  }
}

export async function withEngine<T>(
  workbook: SharedWorkbook,
  use: (client: WorkbookClient) => Promise<T>,
): Promise<T> {
  workbook.evaluate()
  const client = await inProcessClient(workbook.engineBytes())
  try {
    return await use(client)
  } finally {
    client.terminate()
  }
}
