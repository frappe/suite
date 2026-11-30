import * as Y from 'yjs'

import { ROOT } from './schema'

const ROOT_NAMES = new Set<string>(Object.values(ROOT))
const LIST_ROOTS = new Set<string>([ROOT.sheets])

type Rule = (value: unknown) => boolean

const isString: Rule = (v) => typeof v === 'string'
const isNumber: Rule = (v) => typeof v === 'number' && Number.isFinite(v)
const isPlain: Rule = (v) => !(v instanceof Y.AbstractType) && !(v instanceof Uint8Array)
const isIdList: Rule = (v) => v instanceof Y.Array && v.toArray().every(isString)

const VALUE_RULES = {
  [ROOT.inputs]: (v) => isString(v) || isNumber(v),
  [ROOT.sheetMeta]: (v) => isPlain(v) && typeof v === 'object' && v !== null && isString(v.name),
  [ROOT.rows]: isIdList,
  [ROOT.cols]: isIdList,
  [ROOT.tails]: isNumber,
} satisfies Record<string, Rule>

function holdsListItems(type: Y.AbstractType<unknown>): boolean {
  for (let item = type._start; item; item = item.right) if (!item.deleted) return true
  return false
}

function holdsMapEntries(type: Y.AbstractType<unknown>): boolean {
  for (const item of type._map.values()) if (!item.deleted) return true
  return false
}

export function sheetsFault(doc: Y.Doc): string | null {
  for (const [name, type] of doc.share) {
    if (!ROOT_NAMES.has(name)) return 'schema: unknown root'
    if (LIST_ROOTS.has(name) && holdsMapEntries(type)) return `schema: ${name} is not a list`
    if (!LIST_ROOTS.has(name) && holdsListItems(type)) return `schema: ${name} is not a map`
  }

  for (const name of doc.share.keys()) {
    if (LIST_ROOTS.has(name)) {
      if (!doc.getArray(name).toArray().every(isString)) return `schema: ${name} holds a bad value`
      continue
    }
    const rule = VALUE_RULES[name] ?? isPlain
    for (const value of doc.getMap(name).values()) {
      if (!rule(value)) return `schema: ${name} holds a bad value`
    }
  }
  return null
}
