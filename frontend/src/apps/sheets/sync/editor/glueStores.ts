import type { ChartSnapshot } from '../../engine/charts'
import type { CommentsSnapshot } from '../../engine/comments'
import type { CfSnapshot } from '../../engine/cond-format'
import type { FormatsSnapshot } from '../../engine/formats'
import type { MergeSnapshot } from '../../engine/merge'
import type { NamedRangesSnapshot } from '../../engine/named-ranges'
import type { PivotEngine } from '../../engine/pivot'
import type { ProtectionSnapshot } from '../../engine/protection'
import type { SheetValues } from '../../engine/sheet-values'
import type { SlicersSnapshot } from '../../engine/slicers'
import type { SortFilterSnapshot } from '../../engine/sortFilter'
import type { ValidationSnapshot } from '../../engine/validation'

export interface Store<S> {
  snapshot(): S
  restore(snap: S): void
}

export interface GlueStores {
  formats?: Store<FormatsSnapshot>
  comments?: Store<CommentsSnapshot>
  validation?: Store<ValidationSnapshot>
  merge?: Store<MergeSnapshot>
  protection?: Store<ProtectionSnapshot>
  sortFilter?: Store<SortFilterSnapshot>
  view?: Store<Record<string, unknown>>
  hiddenGridlines?: Store<SheetValues<boolean>>
  tabColors?: Store<SheetValues<string>>
  condFormat?: Store<CfSnapshot>
  slicers?: Store<SlicersSnapshot>
  charts?: Store<ChartSnapshot>
  pivot?: Pick<PivotEngine, 'snapshot' | 'restore' | 'list' | 'setExtent'>
  namedRanges?: Store<NamedRangesSnapshot>
}

export type StoreName = keyof GlueStores

export const STORE_NAMES: readonly StoreName[] = [
  'formats',
  'comments',
  'validation',
  'merge',
  'protection',
  'sortFilter',
  'view',
  'hiddenGridlines',
  'tabColors',
  'condFormat',
  'slicers',
  'charts',
  'pivot',
  'namedRanges',
]

export function heldStore<Snapshot>(first: Snapshot): Store<Snapshot> {
  let value = first
  return { snapshot: () => structuredClone(value), restore: (next) => (value = next) }
}
