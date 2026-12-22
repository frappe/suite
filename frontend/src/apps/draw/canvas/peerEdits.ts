import type { PeerDraft, PeerEditDraft } from '../collab/presence'
import { detachUnless, isBindable, routeLine } from './binding'
import { moveLine } from './line-interactions'
import { moveFreeDraw } from './scene'
import { isFreeDraw, isLine, isText, type Shape } from './selection'

export const PEER_EDIT_LINGER_MS = 1500

export interface PeerEditSource {
  pid: number
  selection: readonly string[]
  draft: PeerDraft | null
}

interface PeerEdit {
  draft: PeerEditDraft
  selection: readonly string[]
  baseline: Map<string, Shape>
  endedAt?: number
}

export interface PeerEdits {
  hear: (peers: readonly PeerEditSource[], shapes: readonly Shape[], now: number) => boolean
  shown: (shapes: readonly Shape[]) => Map<string, Shape>
  nextExpiry: () => number | undefined
}

function editDraft(draft: PeerDraft | null): PeerEditDraft | undefined {
  return draft?.kind === 'move' || draft?.kind === 'reshape' ? draft : undefined
}

function targets(draft: PeerEditDraft, selection: readonly string[]): readonly string[] {
  if (draft.kind === 'reshape') return [draft.id]
  return selection.length === draft.count ? selection : []
}

function baselineOf(
  ids: readonly string[],
  shapes: readonly Shape[],
  known: ReadonlyMap<string, Shape> = new Map(),
): Map<string, Shape> {
  const wanted = new Set(ids)
  const baseline = new Map(known)
  for (const shape of shapes) {
    if (baseline.has(shape.id)) continue
    const bound =
      isLine(shape) &&
      [shape.startBinding, shape.endBinding].some((binding) => binding && wanted.has(binding.id))
    if (wanted.has(shape.id) || bound) baseline.set(shape.id, shape)
  }
  return baseline
}

function edited(shape: Shape, draft: PeerEditDraft, selected: ReadonlySet<string>): Shape {
  if (isLine(shape)) {
    if (draft.kind === 'reshape') return shape
    const delta = { x: draft.dx, y: draft.dy }
    return detachUnless(moveLine(shape, delta), (id) => selected.has(id))
  }
  if (draft.kind === 'reshape') {
    const { x, y, width, height, rotation } = draft
    return { ...shape, x, y, width, height, rotation }
  }
  if (isFreeDraw(shape)) return moveFreeDraw(shape, { x: draft.dx, y: draft.dy })
  return { ...shape, x: shape.x + draft.dx, y: shape.y + draft.dy }
}

function canReshape(shape: Shape): boolean {
  return isBindable(shape) && !isText(shape)
}

export function createPeerEdits(): PeerEdits {
  const byPid = new Map<number, PeerEdit>()

  function hear(peers: readonly PeerEditSource[], shapes: readonly Shape[], now: number) {
    let changed = false
    const present = new Set<number>()
    for (const peer of peers) {
      present.add(peer.pid)
      const draft = editDraft(peer.draft)
      const known = byPid.get(peer.pid)
      if (draft) {
        if (known?.draft === draft && known.endedAt === undefined) continue
        const fresh =
          !known ||
          known.endedAt !== undefined ||
          (known.draft.done === true && !draft.done) ||
          known.draft.kind !== draft.kind ||
          (draft.kind === 'reshape' &&
            known.draft.kind === 'reshape' &&
            known.draft.id !== draft.id)
        if (fresh && draft.done) {
          if (known) {
            byPid.delete(peer.pid)
            changed = true
          }
          continue
        }
        const selection = [...peer.selection]
        byPid.set(peer.pid, {
          draft,
          selection,
          baseline: baselineOf(
            targets(draft, selection),
            shapes,
            fresh ? undefined : known.baseline,
          ),
        })
        changed = true
      } else if (known && known.endedAt === undefined) {
        if (known.draft.done) byPid.set(peer.pid, { ...known, endedAt: now })
        else byPid.delete(peer.pid)
        changed = true
      }
    }
    for (const [pid, edit] of byPid) {
      if (
        !present.has(pid) ||
        (edit.endedAt !== undefined && now - edit.endedAt >= PEER_EDIT_LINGER_MS)
      ) {
        byPid.delete(pid)
        changed = true
      }
    }
    return changed
  }

  function shown(shapes: readonly Shape[]) {
    const current = new Map(shapes.map((shape) => [shape.id, shape]))
    const result = new Map<string, Shape>()
    for (const edit of byPid.values()) {
      const ids = targets(edit.draft, edit.selection)
      const selected = new Set(ids)
      const moved = new Map<string, Shape>()
      for (const id of ids) {
        const before = edit.baseline.get(id)
        if (!before || current.get(id) !== before) continue
        if (edit.draft.kind === 'reshape' && !canReshape(before)) continue
        moved.set(id, edited(before, edit.draft, selected))
      }
      if (!moved.size) continue
      const lookup = (id: string) => {
        const shape = moved.get(id) ?? result.get(id) ?? current.get(id)
        return shape && isBindable(shape) ? shape : undefined
      }
      for (const [id, shape] of moved) result.set(id, shape)
      for (const [id, before] of edit.baseline) {
        if (!isLine(before) || selected.has(id) || current.get(id) !== before) continue
        const ends = [before.startBinding, before.endBinding]
        if (!ends.some((binding) => binding && moved.has(binding.id))) continue
        result.set(id, routeLine(before, lookup))
      }
      for (const [id, shape] of moved) {
        if (isLine(shape)) result.set(id, routeLine(shape, lookup))
      }
    }
    return result
  }

  function nextExpiry() {
    let soonest: number | undefined
    for (const edit of byPid.values()) {
      if (edit.endedAt === undefined) continue
      const expiry = edit.endedAt + PEER_EDIT_LINGER_MS
      soonest = soonest === undefined ? expiry : Math.min(soonest, expiry)
    }
    return soonest
  }

  return { hear, shown, nextExpiry }
}
