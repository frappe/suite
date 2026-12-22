import type { ChangedCell } from '../../collab/changes'
import { cellId } from '../../utils/cells'
import type { SavedCopy } from '../copy'
import { OwnTexts } from '../session/ownTexts'
import type { EditResult, SessionStatus, SheetSession } from '../session/types'
import type { Style } from '../steps'
import { readVersion, type StoredVersion } from '../versionFile'
import { SharedWorkbook } from '../workbook'

const STATUS: SessionStatus = {
  canEdit: false,
  canChangeLayout: false,
  unsent: 0,
  saving: 'saved',
  isBehind: false,
  isKeptOnDevice: true,
  isOpenedOffline: false,
  canUndo: false,
  canRedo: false,
  trouble: null,
}

export async function workbookOf(bytes: Uint8Array<ArrayBuffer>): Promise<SharedWorkbook> {
  const version = await readVersion(bytes)
  if (!version) throw new Error('This is not a version of a spreadsheet on the new sync')
  const left = new Set<number>()
  for (;;) {
    const kept = version.changes.filter(({ rev }) => !left.has(rev))
    const workbook = new SharedWorkbook(version.copy, version.oldCopy)
    const failed = kept.find(({ ops }) => fails(() => workbook.apply({ ops })))
    if (!failed) {
      if (!kept.length) workbook.evaluate()
      else if (fails(() => workbook.evaluate())) {
        workbook.free()
        left.add(uncalculated(version, kept))
        continue
      }
      return workbook
    }
    workbook.free()
    left.add(failed.rev)
  }
}

function calculates(version: StoredVersion, changes: StoredVersion['changes']): boolean {
  const workbook = new SharedWorkbook(version.copy, version.oldCopy)
  try {
    return !fails(() => {
      for (const { ops } of changes) workbook.apply({ ops })
      workbook.evaluate()
    })
  } finally {
    workbook.free()
  }
}

function uncalculated(version: StoredVersion, kept: StoredVersion['changes']): number {
  let [works, failsAt] = [0, kept.length]
  while (failsAt - works > 1) {
    const middle = Math.floor((works + failsAt) / 2)
    if (calculates(version, kept.slice(0, middle))) works = middle
    else failsAt = middle
  }
  return kept[works]!.rev
}

function fails(work: () => void): boolean {
  try {
    work()
    return false
  } catch (error) {
    if (error instanceof RangeError && !error.message.includes('call stack')) throw error
    return true
  }
}

export async function openVersion(bytes: Uint8Array<ArrayBuffer>): Promise<SheetSession> {
  const workbook = await workbookOf(bytes)
  const nothing = (): EditResult => ({ state: 'nothing' })
  return {
    workbook,
    status: STATUS,
    listen: () => () => {},
    newIds: () => null,
    waitingTexts: new OwnTexts(),
    edit: nothing,
    begin() {},
    finish: nothing,
    cancel() {},
    undo: nothing,
    redo: nothing,
    copy() {},
    copied: () => null,
    heard() {},
    accessChanged: () => Promise.resolve(),
    sendNow() {},
    kept: () => Promise.resolve([]),
    discardKept: () => Promise.resolve(),
    close() {
      workbook.free()
      return Promise.resolve()
    },
  }
}

const packed = (style: Style | undefined) =>
  JSON.stringify(Object.entries(style ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)))

function contentsOf(workbook: SharedWorkbook, tab: string): Map<string, string> {
  const styles = new Map<string, Style>()
  for (const [r, c, style] of workbook.looks(tab)?.cells ?? []) styles.set(`${r}|${c}`, style)
  const cells = new Set(styles.keys())
  for (const [r, c] of workbook.filled(tab)) cells.add(`${r}|${c}`)
  return new Map(
    [...cells].map((key) => {
      const [r = '', c = ''] = key.split('|')
      return [key, `${workbook.cellText(tab, r, c) ?? ''}\n${packed(styles.get(key))}`]
    }),
  )
}

const NO_CONTENTS = `\n${packed(undefined)}`

export async function changesSince(
  bytes: Uint8Array<ArrayBuffer>,
  now: SavedCopy,
): Promise<ChangedCell[]> {
  const version = await workbookOf(bytes)
  const current = new SharedWorkbook(now, () => now)
  const found: ChangedCell[] = []
  for (const { id, name, rows, cols } of version.lists.live()) {
    const [then, held] = [contentsOf(version, id), contentsOf(current, id)]
    const places: [row: number, col: number][] = []
    for (const key of new Set([...then.keys(), ...held.keys()])) {
      if ((then.get(key) ?? NO_CONTENTS) === (held.get(key) ?? NO_CONTENTS)) continue
      const [r = '', c = ''] = key.split('|')
      const place: [number, number] = [rows.pos(r), cols.pos(c)]
      if (place[0] >= 0 && place[1] >= 0) places.push(place)
    }
    places.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    for (const [row, col] of places) found.push({ sheet: name, cell: cellId(row, col) })
  }
  version.free()
  current.free()
  return found
}
