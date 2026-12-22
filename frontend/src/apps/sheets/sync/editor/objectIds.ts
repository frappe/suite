import { newItemId } from '../../engine/item-id'
import type { Tab } from '../lists'
import type { HeldObject, ObjectType } from '../steps'

const BY_CELL: ReadonlySet<ObjectType> = new Set<ObjectType>(['comment', 'merge', 'validation'])
const BY_NUMBER: ReadonlySet<ObjectType> = new Set<ObjectType>([
  'condFormat',
  'protectedRange',
  'slicer',
])

const HASH_SIZE = 2 ** 48

export function numberOf(id: string): number {
  if (/^[1-9]\d{0,14}$/.test(id)) return Number(id)
  let hash = 7
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % HASH_SIZE
  return hash || 1
}

export class ObjectIds {
  private readonly tabs = new Map<string, Map<string, string>>()

  remember(sheet: string, held: readonly HeldObject[]): void {
    const ids = new Map<string, string>()
    for (const [id, type, { range }] of held) {
      if (BY_CELL.has(type) && range) ids.set(`${type}|${range[0]}|${range[1]}`, id)
      if (BY_NUMBER.has(type)) ids.set(`${type}|${numberOf(id)}`, id)
    }
    this.tabs.set(sheet, ids)
  }

  copy(from: string, to: string): void {
    const ids = new Map<string, string>()
    for (const [key, id] of this.tabs.get(from) ?? []) ids.set(key, `${to}/${id}`)
    this.tabs.set(to, ids)
  }

  at(type: ObjectType, { id: sheet }: Tab, key: string, unknown = newItemId()): string {
    const ids = this.tabs.get(sheet) ?? new Map<string, string>()
    this.tabs.set(sheet, ids)
    const id = ids.get(`${type}|${key}`) ?? unknown
    ids.set(`${type}|${key}`, id)
    return id
  }

  numbered(type: ObjectType, tab: Tab, number: number): string {
    return this.at(type, tab, String(number), String(number))
  }
}
