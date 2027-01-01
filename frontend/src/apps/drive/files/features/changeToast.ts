import { api, client } from '@/api'
import type { DriveFailure } from '@/apps/drive/client/types'
import { toast } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

import { inBatches, refusal } from './batches'

export interface ChangedItem {
  readonly node: string
  readonly title: string
}

export interface MovedItem extends ChangedItem {
  readonly from: string
  readonly to: string
}

const UNDO_DURATION = 10_000

export const ONE_LINE = {
  classes: {
    content: 'min-w-0',
    title: 'whitespace-pre [&>span]:flex [&_b]:min-w-0 [&_b]:truncate [&_b]:font-medium',
  },
}

const changes = new Map<string, symbol[]>()

const pendingUndos: { toast: string | number; run: () => void }[] = []

export function undoLatest(): boolean {
  const latest = pendingUndos.at(-1)
  if (!latest) return false
  latest.run()
  toast.dismiss(latest.toast)
  return true
}

interface Undoable<Item extends ChangedItem> {
  done: string
  undone: string
  stuck: (subject: string) => string
  undo: (items: readonly Item[]) => Promise<DriveFailure[]>
}

function announce<Item extends ChangedItem>(
  items: readonly Item[],
  change: Undoable<Item>,
  undoable = true,
): void {
  if (!items.length) return
  const id = Symbol('change')
  for (const item of items) changes.set(item.node, [...(changes.get(item.node) ?? []), id])
  if (!undoable) {
    toast.success(change.done, ONE_LINE)
    return
  }
  let undone = false
  const forget = () => {
    const index = pendingUndos.findIndex((pending) => pending.run === run)
    if (index >= 0) pendingUndos.splice(index, 1)
  }
  const run = () => {
    if (undone) return
    undone = true
    forget()
    void takeBack(id, items, change)
  }
  const shown = toast.success(change.done, {
    ...ONE_LINE,
    duration: UNDO_DURATION,
    onDismiss: forget,
    onAutoClose: forget,
    action: { label: 'Undo', onClick: run },
  })
  pendingUndos.push({ toast: shown, run })
}

async function takeBack<Item extends ChangedItem>(
  id: symbol,
  items: readonly Item[],
  change: Undoable<Item>,
) {
  const latest = items.filter((item) => changes.get(item.node)?.at(-1) === id)
  const later = items.filter((item) => !latest.includes(item))
  const refused = latest.length ? await change.undo(latest) : []
  for (const item of latest) {
    if (refused.some((failure) => failure.node === item.node)) continue
    const left = (changes.get(item.node) ?? []).filter((each) => each !== id)
    if (left.length) changes.set(item.node, left)
    else changes.delete(item.node)
  }
  const failed = [
    ...later.map((item) => ({
      node: item.node,
      type: 'Changed',
      message:
        later.length === 1 ? 'It changed again after that.' : 'They changed again after that.',
    })),
    ...refused,
  ]
  if (!failed.length) {
    toast.success(change.undone, ONE_LINE)
    return
  }
  const stuck = items.filter((item) => failed.some((failure) => failure.node === item.node))
  const reason = failed.find((failure) => failure.message)?.message
  toast.error(change.stuck(subject(stuck)), reason ? { description: reason } : undefined)
}

export function announceMove(
  items: readonly MovedItem[],
  destination: string,
  undoable = true,
): void {
  announce(
    items,
    {
      done: __('Moved {0} to {1}', [shortSubject(items), shortName(destination)]),
      undone: __('Moved {0} back', [shortSubject(items)]),
      stuck: (what) => __('Could not move {0} back', [what]),
      undo: (moved) => (moved.length === 1 ? moveBack(moved[0]!) : moveAllBack(moved)),
    },
    undoable,
  )
}

export function announceTrash(items: readonly ChangedItem[]): void {
  announce(items, {
    done: __('Moved {0} to Trash', [shortSubject(items)]),
    undone: __('Restored {0}', [shortSubject(items)]),
    stuck: (what) => __('Could not restore {0}', [what]),
    undo: (trashed) => setState(trashed, 'Active'),
  })
}

export function announceCopy(item: ChangedItem, destination: string): void {
  toast.success(__('Copied {0} to {1}', [shortSubject([item]), shortName(destination)]), ONE_LINE)
}

export function announceRestore(items: readonly ChangedItem[]): void {
  announce(items, {
    done: __('Restored {0}', [shortSubject(items)]),
    undone: __('Moved {0} back to Trash', [shortSubject(items)]),
    stuck: (what) => __('Could not move {0} back to Trash', [what]),
    undo: (restored) => setState(restored, 'Trashed'),
  })
}

async function moveBack(item: MovedItem): Promise<DriveFailure[]> {
  try {
    await client.mutation(
      api.drive.nodes.move,
      { node: item.node, parent_node: item.from, expect_parent_node: item.to },
      { silent: true },
    )
    return []
  } catch (cause) {
    return [refusal(item.node, cause)]
  }
}

async function moveAllBack(items: readonly MovedItem[]): Promise<DriveFailure[]> {
  const byMove = new Map<string, MovedItem[]>()
  for (const item of items) {
    const key = `${item.from}\u0000${item.to}`
    byMove.set(key, [...(byMove.get(key) ?? []), item])
  }
  const failed: DriveFailure[] = []
  for (const group of byMove.values()) {
    const first = group[0]
    if (!first) continue
    const nodes = group.map((item) => item.node)
    const patch = { parent_node: first.from, expect_parent_node: first.to }
    try {
      const result = await inBatches(nodes, (chunk) =>
        client.mutation(api.drive.nodes.batch, { nodes: chunk, patch }, { silent: true }),
      )
      failed.push(...result.failed)
    } catch (cause) {
      failed.push(...nodes.map((node) => refusal(node, cause)))
    }
  }
  return failed
}

async function setState(
  items: readonly ChangedItem[],
  state: 'Active' | 'Trashed',
): Promise<DriveFailure[]> {
  const nodes = items.map((item) => item.node)
  try {
    const result = await inBatches(nodes, (chunk) =>
      client.mutation(api.drive.nodes.batch, { nodes: chunk, patch: { state } }, { silent: true }),
    )
    return result.failed
  } catch (cause) {
    return nodes.map((node) => refusal(node, cause))
  }
}

export function subject(items: readonly ChangedItem[]): string {
  return items.length === 1 ? `“${escapeHtml(items[0]!.title)}”` : __('{0} items', [items.length])
}

/**
 * `subject` for a toast shown with `ONE_LINE`, which shortens only the names marked with `<b>`.
 * @param items what the toast is about
 */
export function shortSubject(items: readonly ChangedItem[]): string {
  return items.length === 1 ? `“${shortName(items[0]!.title)}”` : subject(items)
}

function shortName(name: string): string {
  return `<b>${escapeHtml(name)}</b>`
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
