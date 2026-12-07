import { del } from 'idb-keyval'
import { reactive, shallowReactive } from 'vue'

import type { EntityDeclaration } from '@/platform/transport'

interface Entity {
  partition: string
  tag: string
  id: string
  version: string | number | null
  data: Record<string, unknown>
  revision: number
}
type Patch = Record<string, unknown>
interface EntityReference {
  __suiteEntity: string
}
const RETIRED_STORAGE_KEY = 'suite-api-entities-v2'
export function deleteRetiredEntityStore(): void {
  if (typeof indexedDB !== 'undefined') void del(RETIRED_STORAGE_KEY).catch(() => {})
}

export class Entities {
  private readonly records = reactive(new Map<string, Entity>())
  private readonly patches = shallowReactive(new Map<string, readonly Patch[]>())

  normalize<Value>(
    value: Value,
    declaration: EntityDeclaration | null | undefined,
    partition: string,
    revision: number,
  ): Value | EntityReference | unknown[] | Record<string, unknown> {
    if (Array.isArray(value))
      return value.map((item) => this.normalize(item, declaration, partition, revision))
    if (!isRecord(value) || value instanceof Blob) return value
    if (declaration && value[declaration.id] !== undefined && value[declaration.id] !== null) {
      const id = String(value[declaration.id])
      const key = this.key(partition, declaration.tag, id)
      const previous = this.records.get(key)
      const rawVersion = declaration.version ? value[declaration.version] : null
      const version =
        typeof rawVersion === 'string' || typeof rawVersion === 'number' ? rawVersion : null
      if (!previous || (previous.revision <= revision && compare(version, previous.version) >= 0)) {
        const data =
          previous && version !== null && version === previous.version
            ? { ...previous.data, ...value }
            : { ...value }
        const entity = { partition, tag: declaration.tag, id, version, data, revision }
        this.records.set(key, entity)
      }
      return { __suiteEntity: key } satisfies EntityReference
    }
    return Object.fromEntries(
      Object.entries(value).map(([field, child]) => [
        field,
        this.normalize(child, field === 'rows' ? declaration : undefined, partition, revision),
      ]),
    )
  }

  materialize(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.materialize(item))
    if (!isRecord(value) || value instanceof Blob) return value
    if (typeof value.__suiteEntity === 'string') return this.data(value.__suiteEntity)
    return Object.fromEntries(
      Object.entries(value).map(([field, child]) => [field, this.materialize(child)]),
    )
  }

  optimistic<I>(
    partition: string,
    tag: string | undefined,
    input: I,
    ids: readonly string[],
    update?: (input: I, entity: Record<string, unknown>) => Record<string, unknown> | void,
  ) {
    const applied: Array<{ id: string; key: string; patch: Patch }> = []
    if (tag && update) {
      for (const id of ids) {
        const key = this.key(partition, tag, id)
        const data = this.data(key)
        if (!data) continue
        const patch = update(input, { ...data })
        if (!patch) continue
        this.patches.set(key, [...(this.patches.get(key) ?? []), patch])
        applied.push({ id, key, patch })
      }
    }
    const drop = (key: string, patch: Patch) => {
      const pending = this.patches.get(key) ?? []
      if (!pending.includes(patch)) return false
      const rest = pending.filter((other) => other !== patch)
      if (rest.length) this.patches.set(key, rest)
      else this.patches.delete(key)
      return true
    }
    return {
      commit: () => {
        for (const { key, patch } of applied) {
          const entity = this.records.get(key)
          if (drop(key, patch) && entity)
            this.records.set(key, { ...entity, data: { ...entity.data, ...patch } })
        }
      },
      rollback: (only?: readonly string[]) => {
        for (const { id, key, patch } of applied) if (!only || only.includes(id)) drop(key, patch)
      },
    }
  }

  private data(key: string): Record<string, unknown> | undefined {
    const data = this.records.get(key)?.data
    const pending = this.patches.get(key)
    return data && pending?.length ? Object.assign({}, data, ...pending) : data
  }

  clear(): void {
    this.records.clear()
    this.patches.clear()
  }

  private key(partition: string, tag: string, id: string): string {
    return JSON.stringify([partition, tag.replaceAll(' ', '').toLowerCase(), id])
  }
}

function compare(left: string | number | null, right: string | number | null): number {
  if (left === null || right === null) return 0
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right))
}

export function isRecord<Value>(value: Value): value is Value & Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
