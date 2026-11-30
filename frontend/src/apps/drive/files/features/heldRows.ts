import { computed, getCurrentScope, onScopeDispose, ref, shallowRef, watch } from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { DriveNode } from '@/apps/drive/client/types'

import type { FilesSort } from './presentation'

const HELD_SIGN_MS = 150

export function withRows<Row, Extras extends object = object>(
  source: InfiniteQueryState<Row>,
  rows: () => readonly Row[],
  extras?: { [Key in keyof Extras]: TypedPropertyDescriptor<Extras[Key]> },
): InfiniteQueryState<Row> & Readonly<Extras> {
  return Object.create(source, { rows: { enumerable: true, get: rows }, ...extras })
}

export function heldWhileRearranging<Row>(
  source: InfiniteQueryState<Row>,
  place: () => string,
): InfiniteQueryState<Row> & { readonly isHeld: boolean } {
  const held = shallowRef<{ place: string; rows: readonly Row[] } | null>(null)
  watch(
    () => [source.status, source.rows] as const,
    ([status, rows]) => {
      if (status !== 'pending' || rows.length) held.value = { place: place(), rows }
    },
    { immediate: true },
  )
  const holding = computed(
    () => source.status === 'pending' && !source.rows.length && held.value?.place === place(),
  )
  const rows = computed(() => (holding.value && held.value ? held.value.rows : source.rows))
  const isHeld = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(holding, (now) => {
    clearTimeout(timer)
    isHeld.value = false
    if (now) timer = setTimeout(() => (isHeld.value = true), HELD_SIGN_MS)
  })
  if (getCurrentScope()) onScopeDispose(() => clearTimeout(timer))
  return withRows(source, () => rows.value, {
    isHeld: { enumerable: true, get: () => isHeld.value },
  })
}

export interface ListingOrder {
  place: string
  sort: FilesSort
  ascending: boolean
}

interface ListingWithCreatedRows<Row> {
  listing: InfiniteQueryState<Row>
  add(row: Row): void
}

export function withCreatedRows<Row extends DriveNode>(
  source: InfiniteQueryState<Row>,
  order: () => ListingOrder | null,
): ListingWithCreatedRows<Row> {
  const created = shallowRef<{ place: string; rows: readonly Row[] }>({ place: '', rows: [] })
  watch(
    () => source.rows,
    (rows) => {
      const listed = new Set(rows.map((row) => row.name))
      if (created.value.rows.some((row) => listed.has(row.name)))
        created.value = {
          ...created.value,
          rows: created.value.rows.filter((row) => !listed.has(row.name)),
        }
    },
  )
  const rows = computed(() => {
    const current = order()
    if (!current || created.value.place !== current.place) return source.rows
    const shown = [...source.rows]
    const listed = new Set(shown.map((row) => row.name))
    for (const row of created.value.rows) {
      if (listed.has(row.name)) continue
      const at = shown.findIndex((other) => compareInListing(row, other, current) < 0)
      if (at >= 0) shown.splice(at, 0, row)
      else if (!source.hasNext) shown.push(row)
    }
    return shown
  })
  return {
    listing: withRows(source, () => rows.value),
    add(row) {
      const current = order()
      if (!current) return
      const kept = created.value.place === current.place ? created.value.rows : []
      created.value = { place: current.place, rows: [...kept, row] }
    },
  }
}

type Sortable = Pick<
  DriveNode,
  'name' | 'title' | 'kind' | 'modified' | 'size' | 'owner' | 'content_doctype' | 'mime'
>

function compareInListing(
  left: Sortable,
  right: Sortable,
  { sort, ascending }: Pick<ListingOrder, 'sort' | 'ascending'>,
): number {
  const folders = Number(left.kind !== 'folder') - Number(right.kind !== 'folder')
  if (folders) return folders
  const key = compareValues(sortKey(left, sort), sortKey(right, sort))
  if (key) return ascending ? key : -key
  const title = sort === 'title' ? 0 : compareValues(left.title, right.title)
  if (title) return title
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

function sortKey(row: Sortable, sort: FilesSort): string | number | null {
  switch (sort) {
    case 'title':
      return row.title
    case 'modified':
      return row.modified
    case 'size':
      return row.size
    case 'owner':
      return row.owner?.id ?? ''
    case 'kind':
      return `${row.kind === 'document' ? 1 : 2}${row.content_doctype ?? ''}${row.mime ?? ''}`
  }
}

function compareValues(left: string | number | null, right: string | number | null): number {
  if (left === right) return 0
  if (left === null) return -1
  if (right === null) return 1
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), undefined, { sensitivity: 'base' })
}
