import type { GlueStores } from '../../collab/stores'
import type { Lists } from '../lists'
import type { ObjectIds } from './objectIds'
import { ObjectsRead, TabsShown, type StoreObject, type TabState } from './objectKind'
import { SOURCE_KINDS } from './sourceKinds'
import { TAB_KINDS } from './tabKinds'

const KINDS = [...TAB_KINDS, ...SOURCE_KINDS]

export function readObjects(
  stores: GlueStores,
  lists: Lists,
  ids: ObjectIds,
): ReadonlyMap<string, StoreObject> {
  const into = new ObjectsRead(lists, ids)
  for (const kind of KINDS) kind.read(stores, into)
  return into.objects
}

export function writeObjects(stores: GlueStores, lists: Lists, states: readonly TabState[]): void {
  const from = new TabsShown(lists, states)
  for (const kind of KINDS) kind.write(stores, from)
}
