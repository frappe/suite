import type { Lists } from '../lists'
import { canonical } from '../objects'
import { fromIds, type CellText } from '../refs'
import type { ObjectValue, PutStep, TabStep } from '../steps'
import type { SharedWorkbook } from '../workbook'
import type { FormCell } from './forms'

interface OwnText {
  text: CellText
  base: CellText
  numFmt?: string
  cells?: FormCell[]
}

interface OwnObject {
  value: ObjectValue | null
  base: ObjectValue | null
}

type Rows = Map<string, Map<string, OwnText>>

interface Copy {
  from: string
  rows: Rows
  objects: Map<string, OwnObject>
}

type Put = Pick<PutStep, 'sheet' | 'type' | 'id' | 'value' | 'before'>
type ObjectPlace = Pick<Put, 'sheet' | 'type' | 'id'>

export const isRetyped = (text: CellText): boolean =>
  typeof text !== 'string' || /^[=+-]/.test(text)

const objectKey = ({ sheet, type, id }: ObjectPlace) => `${sheet}|${type}|${id}`

export class OwnTexts {
  private readonly tabs = new Map<string, Rows>()
  private readonly objects = new Map<string, OwnObject>()
  private readonly copies = new Map<string, Copy>()
  private readonly added: TabStep[] = []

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

  note(sheet: string, { r, c, text, before, isAgain, numFmt }: FormCell): void {
    const held = isAgain ? this.get(sheet, r, c) : undefined
    const base = held ? held.base : before
    const format = numFmt ?? held?.numFmt
    this.set(sheet, r, c, format === undefined ? { text, base } : { text, base, numFmt: format })
  }

  notePut(put: Put): void {
    const key = objectKey(put)
    const held = this.objects.get(key)
    const isAgain = held && canonical(held.value) === canonical(put.before)
    this.objects.set(key, { value: put.value, base: isAgain ? held.base : put.before })
  }

  noteTab(step: TabStep): void {
    if (step.do !== 'add' && step.do !== 'duplicate') return
    this.added.push(step)
    if (step.do !== 'duplicate') return
    const { from } = step
    const rows: Rows = new Map()
    for (const [r, cells] of this.tabs.get(from) ?? []) rows.set(r, new Map(cells))
    const objects = new Map([...this.objects].filter(([key]) => key.startsWith(`${from}|`)))
    this.copies.set(step.sheet, { from, rows, objects })
  }

  addTabs(lists: Lists): boolean {
    for (const step of this.added) lists.apply(step)
    return this.added.length > 0
  }

  copyOf(sheet: string): string | undefined {
    return this.copies.get(sheet)?.from
  }

  *copiedTabs(): Generator<[sheet: string, from: string]> {
    for (const [sheet, { from }] of this.copies) yield [sheet, from]
  }

  copiedText(sheet: string, r: string, c: string): CellText | undefined {
    return this.copies.get(sheet)?.rows.get(r)?.get(c)?.text
  }

  copiedObject(sheet: string, source: ObjectPlace): ObjectValue | null | undefined {
    return this.copies.get(sheet)?.objects.get(objectKey(source))?.value
  }

  *all(): Generator<[sheet: string, r: string, c: string]> {
    for (const sheet of this.tabs.keys()) for (const [r, c] of this.in(sheet)) yield [sheet, r, c]
  }

  *in(sheet: string): Generator<[r: string, c: string]> {
    for (const [r, cells] of this.tabs.get(sheet) ?? []) for (const c of cells.keys()) yield [r, c]
  }

  waitingFor(workbook: SharedWorkbook, sheet: string, r: string, c: string): CellText | undefined {
    const own = this.get(sheet, r, c)
    return own && this.isLanding(workbook, sheet, r, c, own) ? own.text : undefined
  }

  numFmtFor(workbook: SharedWorkbook, sheet: string, r: string, c: string): string | undefined {
    const own = this.get(sheet, r, c)
    return own && this.isLanding(workbook, sheet, r, c, own) ? own.numFmt : undefined
  }

  copiedFor(workbook: SharedWorkbook, sheet: string, r: string, c: string): CellText | undefined {
    const copy = this.copies.get(sheet)
    const own = copy?.rows.get(r)?.get(c)
    return copy && own && this.isLanding(workbook, copy.from, r, c, own) ? own.text : undefined
  }

  objectFor(put: ObjectPlace, now: ObjectValue | null): ObjectValue | null | undefined {
    const own = this.objectOf(put)
    return own && canonical(own.base) === canonical(now) ? own.value : undefined
  }

  copiedObjectFor(
    sheet: string,
    source: ObjectPlace,
    now: ObjectValue | null,
  ): ObjectValue | null | undefined {
    const own = this.copies.get(sheet)?.objects.get(objectKey(source))
    return own && canonical(own.base) === canonical(now) ? own.value : undefined
  }

  objectOf(put: ObjectPlace): OwnObject | undefined {
    return this.objects.get(objectKey(put))
  }

  private isLanding(
    workbook: SharedWorkbook,
    sheet: string,
    r: string,
    c: string,
    own: OwnText,
  ): boolean {
    const at = this.shownAs(workbook, sheet)
    const now = workbook.cellText(at, r, c) ?? ''
    const isNow = (text: CellText) => fromIds(text, at, workbook.lists) === now
    const [kept] =
      isNow(own.base) || !isRetyped(own.base)
        ? [own.base]
        : workbook.keptAs([{ sheet: at, r, c, text: own.base }])
    return isNow(kept ?? own.base)
  }

  private shownAs(workbook: SharedWorkbook, sheet: string): string {
    const from = workbook.lists.tab(sheet) ? undefined : this.copyOf(sheet)
    return from === undefined ? sheet : this.shownAs(workbook, from)
  }
}
