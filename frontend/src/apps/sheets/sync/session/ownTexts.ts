import { canonical } from '../objects'
import { fromIds, type CellText } from '../refs'
import type { ObjectValue, PutStep } from '../steps'
import type { SharedWorkbook } from '../workbook'
import type { FormCell } from './forms'

interface OwnText {
  text: CellText
  base: CellText
  cells?: FormCell[]
}

interface OwnObject {
  value: ObjectValue | null
  base: ObjectValue | null
}

type Put = Pick<PutStep, 'sheet' | 'type' | 'id' | 'value' | 'before'>

export const isRetyped = (text: CellText): boolean =>
  typeof text !== 'string' || /^[=+-]/.test(text)

const objectKey = ({ sheet, type, id }: Pick<Put, 'sheet' | 'type' | 'id'>) =>
  `${sheet}|${type}|${id}`

export class OwnTexts {
  private readonly tabs = new Map<string, Map<string, Map<string, OwnText>>>()
  private readonly objects = new Map<string, OwnObject>()
  private readonly copies = new Map<string, string>()

  get(sheet: string, r: string, c: string): OwnText | undefined {
    return this.tabs.get(sheet)?.get(r)?.get(c)
  }

  set(sheet: string, r: string, c: string, own: OwnText): void {
    let rows = this.tabs.get(sheet)
    if (!rows) this.tabs.set(sheet, (rows = new Map()))
    let cells = rows.get(r)
    if (!cells) rows.set(r, (cells = new Map()))
    cells.set(c, own)
  }

  note(sheet: string, { r, c, text, before, isAgain }: FormCell): void {
    const held = isAgain ? this.get(sheet, r, c) : undefined
    const base = held ? held.base : before
    this.set(sheet, r, c, { text, base })
  }

  notePut(put: Put): void {
    const key = objectKey(put)
    const held = this.objects.get(key)
    const isAgain = held && canonical(held.value) === canonical(put.before)
    this.objects.set(key, { value: put.value, base: isAgain ? held.base : put.before })
  }

  noteCopy(sheet: string, from: string): void {
    this.copies.set(sheet, from)
  }

  copyOf(sheet: string): string | undefined {
    return this.copies.get(sheet)
  }

  *in(sheet: string): Generator<[r: string, c: string]> {
    for (const [r, cells] of this.tabs.get(sheet) ?? []) for (const c of cells.keys()) yield [r, c]
  }

  waitingFor(workbook: SharedWorkbook, sheet: string, r: string, c: string): CellText | undefined {
    const own = this.get(sheet, r, c)
    if (!own) return undefined
    const at = this.shownAs(workbook, sheet)
    const now = workbook.cellText(at, r, c) ?? ''
    const isNow = (text: CellText) => fromIds(text, at, workbook.lists) === now
    const [kept] =
      isNow(own.base) || !isRetyped(own.base)
        ? [own.base]
        : workbook.keptAs([{ sheet: at, r, c, text: own.base }])
    return isNow(kept ?? own.base) ? own.text : undefined
  }

  objectFor(
    put: Pick<Put, 'sheet' | 'type' | 'id'>,
    now: ObjectValue | null,
  ): ObjectValue | null | undefined {
    const own = this.objectOf(put)
    return own && canonical(own.base) === canonical(now) ? own.value : undefined
  }

  objectOf(put: Pick<Put, 'sheet' | 'type' | 'id'>): OwnObject | undefined {
    return this.objects.get(objectKey(put))
  }

  private shownAs(workbook: SharedWorkbook, sheet: string): string {
    const from = workbook.lists.tab(sheet) ? undefined : this.copies.get(sheet)
    return from === undefined ? sheet : this.shownAs(workbook, from)
  }
}
