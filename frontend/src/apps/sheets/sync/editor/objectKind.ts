import type { GlueStores } from '../../collab/stores'
import type { Rect } from '../../engine/types'
import { cellId } from '../../utils/cells'
import type { Lists, Tab } from '../lists'
import type { HeldLine, HeldObject, Json, ObjectType, ObjectValue } from '../steps'
import type { ObjectIds } from './objectIds'
import { idsOf, rectOf } from './places'
import { stored } from './values'

export interface StoreObject {
  sheet: string
  type: ObjectType
  value: ObjectValue
}

export interface TabState {
  tab: Tab
  objects: readonly HeldObject[]
  rows: readonly HeldLine[]
  cols: readonly HeldLine[]
}

export interface Placed {
  id: string
  value: ObjectValue
  rect: Rect
}

export interface ObjectKind {
  read(stores: GlueStores, into: ObjectsRead): void
  write(stores: GlueStores, from: TabsShown): void
}

export class ObjectsRead {
  readonly objects = new Map<string, StoreObject>()

  constructor(
    readonly lists: Lists,
    readonly ids: ObjectIds,
  ) {}

  put(id: string, tab: Tab, type: ObjectType, value: ObjectValue): void {
    this.objects.set(id, { sheet: tab.id, type, value })
  }

  setting(tab: Tab, type: ObjectType, value: ObjectValue): void {
    this.put(`${tab.id}/${type}`, tab, type, value)
  }

  atCell(tab: Tab, type: ObjectType, rect: Rect, value: Record<string, Json>): void {
    const range = idsOf(tab, rect)
    if (range)
      this.put(this.ids.at(type, tab, `${range[0]}|${range[1]}`), tab, type, { range, ...value })
  }

  eachTab<Value>(
    snapshot: Record<string, Value> | undefined,
    visit: (tab: Tab, value: Value) => void,
  ): void {
    for (const [name, value] of Object.entries(snapshot ?? {})) {
      const tab = this.lists.named(name)
      if (tab && value) visit(tab, value)
    }
  }
}

export class TabObjects {
  constructor(private readonly state: TabState) {}

  of(type: ObjectType): [id: string, value: ObjectValue][] {
    return this.state.objects.flatMap(([id, held, value]) => (held === type ? [[id, value]] : []))
  }

  setting(type: ObjectType): ObjectValue | undefined {
    return this.of(type)[0]?.[1]
  }

  placed(type: ObjectType): Placed[] {
    return this.of(type).flatMap(([id, { range, ...value }]) => {
      const rect = range && rectOf(this.state.tab, range)
      return rect ? [{ id, value, rect }] : []
    })
  }

  inOrder(type: ObjectType): Placed[] {
    return this.placed(type).sort((a, b) => orderOf(a.value) - orderOf(b.value))
  }

  byCell<Value>(type: ObjectType): Record<string, Value> {
    const cells = this.placed(type).map(({ rect, value }) => [
      cellId(rect.r0, rect.c0),
      stored<Value>(value),
    ])
    return Object.fromEntries(cells)
  }
}

export const orderOf = ({ order }: ObjectValue) => (typeof order === 'number' ? order : 0)

interface PerTabStore<Value> {
  snapshot(): Record<string, Value>
  restore(next: Record<string, Value>): void
}

export class TabsShown {
  private readonly changed: ReadonlySet<string>

  constructor(
    readonly lists: Lists,
    readonly states: readonly TabState[],
  ) {
    this.changed = new Set(states.map(({ tab }) => tab.name))
  }

  isKept(name: string | undefined): boolean {
    return name !== undefined && !this.changed.has(name) && !!this.lists.named(name)
  }

  restore<Value>(
    store: PerTabStore<Value> | undefined,
    valueOf: (objects: TabObjects, state: TabState) => Value | null | undefined,
  ): void {
    if (!store) return
    const held = Object.entries(store.snapshot()).filter(([name]) => this.isKept(name))
    const next = Object.fromEntries(held)
    for (const state of this.states) {
      const value = valueOf(new TabObjects(state), state)
      if (value != null) next[state.tab.name] = value
    }
    store.restore(next)
  }
}
