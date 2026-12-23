import { fromRuns, toRuns, type Run } from '../ids'
import type { Lists, Tab } from '../lists'
import { fromIds, isFormula, pointTo, toIds, type CellText, type Formula } from '../refs'
import type { FormatStep, ObjectValue, Style } from '../steps'
import type { SharedWorkbook } from '../workbook'
import { isWrite, type FormCell, type FormStep, type WriteForm } from './forms'
import { OwnTexts } from './ownTexts'
import type { CellArea, CellPlace, Edit } from './types'

function meantBy(text: string, sheet: string, lists: Lists): CellText {
  if (!/^[+-]/.test(text)) return toIds(text, sheet, lists)
  const formula = toIds(`=${text.replace(/^\+/, '')}`, sheet, lists)
  const hasRefs = typeof formula !== 'string' && formula.some((part) => typeof part !== 'string')
  return hasRefs ? formula : text
}

export const cellKey = (sheet: string, r: string, c: string) => `${sheet}|${r}|${c}`

function wellFormed<One extends Edit>(edit: One): One {
  const clean = (_: string, value: unknown) =>
    typeof value === 'string' ? value.toWellFormed() : value
  return JSON.parse(JSON.stringify(edit), clean)
}

export function toForm(
  edits: readonly Edit[],
  workbook: SharedWorkbook,
  waiting?: OwnTexts,
): FormStep[] {
  const own = waiting && { waiting, now: new OwnTexts() }
  return edits.flatMap((given): FormStep[] => {
    const edit = given.op === 'set' ? given : wellFormed(given)
    const { lists } = workbook
    switch (edit.op) {
      case 'set':
        return typedSteps(edit, workbook, own)
      case 'moveCells':
        return movedCells(edit, workbook, own)
      case 'name': {
        const { name, to, formula } = edit
        const held = workbook.names().find((one) => one.name.toLowerCase() === name.toLowerCase())
        const refersTo = formula === null ? null : toIds(`=${formula}`, null, lists)
        const form = {
          op: 'name' as const,
          name,
          formula: refersTo,
          before: held?.refersTo ?? null,
        }
        return [to === undefined ? form : { ...form, to }]
      }
      case 'tab':
        own?.now.noteTab(edit)
        if (edit.do !== 'rename') return [edit]
        return [{ ...edit, was: lists.tab(edit.sheet)?.name ?? '' }]
      case 'put': {
        if (edit.sheet === null) {
          const order = workbook.savedDateOrder
          return [{ ...edit, before: order && { order } }]
        }
        const { saw, ...put } = edit
        const { sheet } = put
        const seen = saw === undefined ? ownObject(workbook, edit, own) : saw
        const held = put.type === 'extent' && seen ? { rows: seen.rows, cols: seen.cols } : seen
        const ids = (value: ObjectValue | null) =>
          isFormula(value?.formula)
            ? { ...value, formula: toIds(value.formula, sheet, lists) }
            : value
        const form = { ...put, value: ids(put.value), before: ids(held) }
        own?.now.notePut(form)
        return [form]
      }
      default:
        return [edit]
    }
  })
}

function heldObject(
  workbook: SharedWorkbook,
  { sheet, type, id }: { sheet: string; type: string; id: string },
): ObjectValue | null {
  const ids = new Set([id, `${sheet}/${type}`])
  const held = workbook.objects(sheet).find(([one, kind]) => kind === type && ids.has(one))
  return held?.[2] ?? null
}

type ObjectPlace = { sheet: string; type: string; id: string }

function ownObject(
  workbook: SharedWorkbook,
  put: ObjectPlace,
  own: Own | undefined,
): ObjectValue | null {
  const same = own?.now.objectOf(put)
  if (same) return same.value
  const now = workbook.lists.tab(put.sheet)
    ? heldObject(workbook, put)
    : copiedObject(workbook, put, own)
  const mine = own?.waiting.objectFor(put, now)
  return mine === undefined ? now : mine
}

function copiedObject(
  workbook: SharedWorkbook,
  put: ObjectPlace,
  own: Own | undefined,
): ObjectValue | null {
  const { sheet, type, id } = put
  const from = own?.now.copyOf(sheet)
  const before = from === undefined ? own?.waiting.copyOf(sheet) : undefined
  const source = from ?? before
  if (!own || source === undefined) return null
  const local = id.startsWith(`${sheet}/`) ? id.slice(sheet.length + 1) : id
  const place = { sheet: source, type, id: local === type ? `${source}/${type}` : local }
  const held = workbook.lists.tab(source)
    ? heldObject(workbook, place)
    : copiedObject(workbook, place, own)
  const copied =
    from === undefined
      ? own.waiting.copiedObjectFor(sheet, place, held)
      : own.now.copiedObject(sheet, place)
  const mine =
    copied !== undefined || from === undefined ? copied : own.waiting.objectFor(place, held)
  const value = mine === undefined ? held : mine
  const formula = value?.formula
  return formula === undefined || !value
    ? value
    : { ...value, formula: pointTo(formula, source, sheet) }
}

interface Own {
  waiting: OwnTexts
  now: OwnTexts
}

function ownText(
  workbook: SharedWorkbook,
  own: Own | undefined,
  sheet: string,
  r: string,
  c: string,
): CellText | undefined {
  return own?.now.get(sheet, r, c)?.text ?? own?.waiting.waitingFor(workbook, sheet, r, c)
}

function heldMeaning(
  workbook: SharedWorkbook,
  own: Own | undefined,
  sheet: string,
  r: string,
  c: string,
): CellText {
  return heldAt(workbook, own, sheet, r, c).text
}

function heldAt(
  workbook: SharedWorkbook,
  own: Own | undefined,
  sheet: string,
  r: string,
  c: string,
): { text: CellText; at: string } {
  const saved = () => ({ text: workbook.cellMeaning(sheet, r, c) ?? '', at: sheet })
  if (!own || workbook.lists.tab(sheet)) return saved()
  const { now, waiting } = own
  const from = now.copyOf(sheet)
  const before = from === undefined ? waiting.copyOf(sheet) : undefined
  const source = from ?? before
  if (source === undefined) return saved()
  const text =
    from === undefined
      ? waiting.copiedFor(workbook, sheet, r, c)
      : (now.copiedText(sheet, r, c) ?? waiting.waitingFor(workbook, from, r, c))
  return text === undefined ? heldAt(workbook, own, source, r, c) : { text, at: source }
}

function heldNumFmt(
  workbook: SharedWorkbook,
  own: Own | undefined,
  sheet: string,
  r: string,
  c: string,
): string {
  const mine = own?.now.get(sheet, r, c)?.numFmt ?? own?.waiting.numFmtFor(workbook, sheet, r, c)
  if (mine !== undefined) return mine
  const from = workbook.lists.tab(sheet)
    ? undefined
    : (own?.now.copyOf(sheet) ?? own?.waiting.copyOf(sheet))
  return from === undefined ? workbook.numFmt(sheet, r, c) : heldNumFmt(workbook, own, from, r, c)
}

function tabOf(workbook: SharedWorkbook, own: Own | undefined, sheet: string): Tab | undefined {
  const held = workbook.lists.tab(sheet)
  if (held || !own) return held
  const lists = workbook.lists.clone()
  const isAdded = [own.waiting, own.now].map((texts) => texts.addTabs(lists)).some(Boolean)
  return isAdded ? lists.tab(sheet) : undefined
}

function typedSteps(
  edit: Edit & { op: 'set' },
  workbook: SharedWorkbook,
  own: Own | undefined,
): WriteForm[] {
  const { sheet } = edit
  let cells: FormCell[] = []
  const steps: WriteForm[] = [{ op: 'set', sheet, cells }]
  for (const typed of edit.cells) {
    const { row, col } = typed
    const earlier = own?.now.get(sheet, row, col)
    if (earlier?.cells === cells) steps.push({ op: 'set', sheet, cells: (cells = []) })
    const written = earlier?.text ?? own?.waiting.waitingFor(workbook, sheet, row, col)
    const cell = typedCell(sheet, typed, workbook, written, own)
    const numFmt = cell.numFmt ?? earlier?.numFmt
    const mine = { text: cell.text, base: cell.before, cells }
    own?.now.set(sheet, row, col, numFmt === undefined ? mine : { ...mine, numFmt })
    cells.push(cell)
  }
  return steps
}

function typedCell(
  sheet: string,
  { row, col, text, numFmt, saw }: (Edit & { op: 'set' })['cells'][number],
  workbook: SharedWorkbook,
  written: CellText | undefined,
  own: Own | undefined,
): FormCell {
  const typed = meantBy(text.toWellFormed(), sheet, workbook.lists)
  const cell = { r: row, c: col, text: typed, numFmt: numFmt ?? null }
  if (written !== undefined) return { ...cell, before: written, isAgain: true }
  const isOld = saw !== undefined && saw !== workbook.cellText(sheet, row, col)
  const before = isOld
    ? toIds(saw, sheet, workbook.lists)
    : heldMeaning(workbook, own, sheet, row, col)
  return { ...cell, before }
}

export function textsIn(area: CellArea, workbook: SharedWorkbook): string[][] | null {
  const tab = workbook.lists.tab(area.sheet)
  const rows = fromRuns(area.rows)
  const cols = fromRuns(area.cols)
  if (!tab || rows.some((r) => tab.rows.pos(r) < 0) || cols.some((c) => tab.cols.pos(c) < 0))
    return null
  return rows.map((r) => cols.map((c) => workbook.cellText(area.sheet, r, c) ?? ''))
}

function movedCells(
  { from, to }: { from: CellArea; to: CellPlace },
  workbook: SharedWorkbook,
  own: Own | undefined,
) {
  const source = tabOf(workbook, own, from.sheet)
  const target = tabOf(workbook, own, to.sheet)
  if (!source || !target) return []
  const [top, left] = [target.rows.pos(to.row), target.cols.pos(to.col)]
  const places = new Map<string, { r: string; c: string }>()
  const cells: FormCell[] = []
  const emptied: FormCell[] = []
  const read = (sheet: string, r: string, c: string) => {
    const mine = ownText(workbook, own, sheet, r, c)
    return mine === undefined
      ? { text: heldMeaning(workbook, own, sheet, r, c) }
      : { text: mine, isAgain: true }
  }
  const rows = fromRuns(from.rows)
  const cols = fromRuns(from.cols)
  for (const [i, r] of rows.entries())
    for (const [j, c] of cols.entries()) {
      const [row, col] = [target.rows.at(top + i), target.cols.at(left + j)]
      if (row && col) places.set(cellKey(from.sheet, r, c), { r: row, c: col })
    }
  if (places.size < rows.length * cols.length) return []
  const filled = new Set([...places.values()].map(({ r, c }) => cellKey(to.sheet, r, c)))
  const point = (text: CellText, at: string, now: string) =>
    pointAtMoved(text, at, now, to.sheet, places)
  for (const r of rows)
    for (const c of cols) {
      const place = places.get(cellKey(from.sheet, r, c))
      if (!place) continue
      const held = read(from.sheet, r, c)
      const numFmt = heldNumFmt(workbook, own, from.sheet, r, c)
      const { text: before, isAgain } = read(to.sheet, place.r, place.c)
      cells.push({
        ...place,
        text: point(held.text, from.sheet, to.sheet),
        before,
        numFmt,
        from: { r, c },
        ...(isAgain && { isAgain }),
      })
      if (!filled.has(cellKey(from.sheet, r, c)))
        emptied.push({
          r,
          c,
          text: '',
          before: held.text,
          numFmt: null,
          ...(held.isAgain && { isAgain: true }),
        })
    }
  for (const cell of cells) own?.now.note(to.sheet, cell)
  for (const cell of emptied) own?.now.note(from.sheet, cell)
  return [
    { op: 'paste', sheet: to.sheet, cells, cut: { sheet: from.sheet, cells: emptied } },
    ...followersOf(
      workbook,
      (key) => filled.has(key) || places.has(key),
      (ids, tab) => point(ids, tab, tab),
      ownFormulas(workbook, own),
    ),
  ]
}

interface OwnFormula {
  tab: string
  r: string
  c: string
  ids: CellText
  isAgain?: true
}

function ownFormulas(workbook: SharedWorkbook, own: Own | undefined): Map<string, OwnFormula> {
  const formulas = new Map<string, OwnFormula>()
  if (!own) return formulas
  const texts = [own.waiting, own.now]
  for (const [tab, from] of texts.flatMap((one) => [...one.copiedTabs()])) {
    if (workbook.lists.tab(tab)) continue
    const sources = sourcesOf(workbook, own, from)
    const cells = new Map<string, [r: string, c: string]>()
    for (const { tab: held, r, c } of workbook.formulas())
      if (held === sources.at(-1)) cells.set(cellKey(tab, r, c), [r, c])
    for (const source of sources)
      for (const one of texts)
        for (const [r, c] of one.in(source)) cells.set(cellKey(tab, r, c), [r, c])
    const copies = [tab, ...sources]
    for (const [r, c] of cells.values()) {
      const held = heldAt(workbook, own, tab, r, c)
      let ids = held.text
      if (typeof ids === 'string') continue
      const at = held.at
      for (let i = copies.indexOf(at); i > 0; i--) ids = pointTo(ids, copies[i]!, copies[i - 1]!)
      formulas.set(cellKey(tab, r, c), { tab, r, c, ids })
    }
  }
  for (const one of texts)
    for (const [tab, r, c] of one.all()) {
      const ids = ownText(workbook, own, tab, r, c)
      if (ids !== undefined) formulas.set(cellKey(tab, r, c), { tab, r, c, ids, isAgain: true })
    }
  return formulas
}

function sourcesOf(workbook: SharedWorkbook, own: Own, from: string): string[] {
  const sources = [from]
  for (let at = from; !workbook.lists.tab(at);) {
    const next = own.now.copyOf(at) ?? own.waiting.copyOf(at)
    if (next === undefined || sources.includes(next)) break
    sources.push((at = next))
  }
  return sources
}

function followersOf(
  workbook: SharedWorkbook,
  skips: (key: string, ids: CellText) => boolean,
  point: (ids: CellText, tab: string) => CellText,
  own: ReadonlyMap<string, OwnFormula> = new Map(),
): WriteForm[] {
  const followers = new Map<string, FormCell[]>()
  const formulas = function* (): Generator<OwnFormula> {
    for (const one of workbook.formulas()) if (!own.has(cellKey(one.tab, one.r, one.c))) yield one
    yield* own.values()
  }
  for (const { tab, r, c, ids, isAgain } of formulas()) {
    if (skips(cellKey(tab, r, c), ids)) continue
    const text = point(ids, tab)
    if (text === ids) continue
    const held = followers.get(tab) ?? []
    followers.set(tab, held)
    held.push({ r, c, text, before: ids, numFmt: null, ...(isAgain && { isAgain }) })
  }
  return [...followers].map(([sheet, cells]) => ({ op: 'set', sheet, cells }))
}

export interface Moved {
  from: string
  places: Map<string, { r: string; c: string }>
  readers: Map<string, string>
}

export function movesIn(form: readonly FormStep[], workbook: SharedWorkbook): Moved[] {
  const written = new Set(
    form.flatMap((step) =>
      isWrite(step) ? step.cells.map(({ r, c }) => cellKey(step.sheet, r, c)) : [],
    ),
  )
  return form.flatMap((step): Moved[] => {
    if (!isWrite(step) || !step.cut) return []
    const { sheet } = step.cut
    const places = new Map<string, { r: string; c: string }>()
    for (const { r, c, from } of step.cells) if (from) places.set(cellKey(step.sheet, r, c), from)
    if (!places.size) return []
    const readers = new Map<string, string>()
    for (const { tab, r, c, ids } of workbook.formulas()) {
      const key = cellKey(tab, r, c)
      if (!written.has(key) && pointAtMoved(ids, tab, tab, sheet, places) !== ids)
        readers.set(key, JSON.stringify(ids))
    }
    return [{ from: sheet, places, readers }]
  })
}

export function movedBack(
  moves: readonly Moved[],
  undo: readonly FormStep[],
  workbook: SharedWorkbook,
): FormStep[] | null {
  const { lists } = workbook
  const moved = new Set<string>()
  for (const { from, places } of moves)
    for (const [key, { r, c }] of places) moved.add(key).add(cellKey(from, r, c))
  const left = new Map<string, string>()
  const isAsLeft = (sheet: string, { r, c, text, before }: FormCell) => {
    const now = left.get(cellKey(sheet, r, c)) ?? workbook.cellText(sheet, r, c) ?? ''
    return [before, text].some((one) => fromIds(one, sheet, lists) === now)
  }
  const written = new Set(moved)
  const form: FormStep[] = []
  for (const step of undo) {
    if (!isWrite(step)) {
      form.push(step)
      continue
    }
    const cells: FormCell[] = []
    for (const cell of step.cells) {
      const key = cellKey(step.sheet, cell.r, cell.c)
      if (isAsLeft(step.sheet, cell)) {
        cells.push(cell)
        written.add(key)
        left.set(key, fromIds(cell.text, step.sheet, lists))
      } else if (moved.has(key)) return null
    }
    if (cells.length) form.push({ ...step, cells })
  }
  const isReader = (key: string, ids: CellText) =>
    moves.some(({ readers }) => readers.get(key) === JSON.stringify(ids))
  form.push(
    ...followersOf(
      workbook,
      (key, ids) => written.has(key) || isReader(key, ids),
      (ids, tab) =>
        moves.reduce((held, { from, places }) => pointAtMoved(held, tab, tab, from, places), ids),
    ),
  )
  return form
}

interface StillOwn {
  form: FormStep[]
  isCut: boolean
}

export function stillOwn(undo: readonly FormStep[], workbook: SharedWorkbook): StillOwn {
  let isCut = false
  const form = undo.flatMap((step): FormStep[] => {
    if (isWrite(step)) {
      const cells = step.cells.flatMap((cell) => ownNumFmt(step.sheet, cell, workbook))
      isCut ||= cells.length < step.cells.length
      return cells.length ? [{ ...step, cells }] : []
    }
    if (step.op !== 'format' || !step.expect) return [step]
    const { prop, value } = step.expect
    const owned = workbook.ownedFormat(step, prop, value)
    isCut ||= owned.isCut
    return owned.steps.map((one): FormatStep => {
      const now = one.set?.[prop]
      return one === owned.steps[0] || now === undefined
        ? one
        : { ...one, expect: { prop, value: now } }
    })
  })
  return { form, isCut }
}

function ownNumFmt(sheet: string, cell: FormCell, workbook: SharedWorkbook): FormCell[] {
  if (cell.numFmtNow === undefined || workbook.numFmt(sheet, cell.r, cell.c) === cell.numFmtNow)
    return [cell]
  const now = workbook.cellText(sheet, cell.r, cell.c) ?? ''
  if (fromIds(cell.text, sheet, workbook.lists) === now) return []
  const { numFmtNow: _numFmtNow, ...rest } = cell
  return [{ ...rest, numFmt: workbook.numFmt(sheet, cell.r, cell.c) }]
}

type Ref = Exclude<Formula[number], string | { ghost: unknown }>

function pointAtMoved(
  text: CellText,
  at: string,
  now: string,
  target: string,
  places: ReadonlyMap<string, { r: string; c: string }>,
): CellText {
  if (typeof text === 'string') return text
  let isMoved = false
  const placeOf = (tab: string | null, end: Ref['a']) =>
    typeof end.row === 'string' && typeof end.col === 'string'
      ? places.get(cellKey(tab ?? at, end.row, end.col))
      : undefined
  const parts = text.map((part): Formula[number] => {
    if (typeof part === 'string' || 'ghost' in part) return part
    const a = placeOf(part.tab, part.a)
    const b = part.b && placeOf(part.tab, part.b)
    if (a && (!part.b || b)) {
      isMoved = true
      return {
        tab: part.tab === null && target === now ? null : target,
        a: { ...part.a, row: a.r, col: a.c },
        b: part.b && b ? { ...part.b, row: b.r, col: b.c } : null,
      }
    }
    if (part.tab !== null || at === now) return part
    isMoved = true
    return { ...part, tab: at }
  })
  return isMoved ? parts : text
}

type Insert = Extract<Edit, { op: 'insert' }>

export function addedLines(
  workbook: SharedWorkbook,
  insert: Omit<Insert, 'op'>,
  like: string | null,
  numberFormats: readonly [across: string, numberFormat: string][],
): Edit[] {
  const { sheet, axis, ids } = insert
  const edits: Edit[] = [{ op: 'insert', ...insert }]
  const format = (across: string | null, look: Style) => {
    const { hyperlink: _link, num_fmt: _numFmt, ...set } = look
    const other = across === null ? null : toRuns([across])
    const range: [Run[] | null, Run[] | null] = axis === 'row' ? [[ids], other] : [other, [ids]]
    if (Object.keys(set).length) edits.push({ op: 'format', sheet, ranges: [range], set })
  }
  const looks = like === null ? null : workbook.looks(sheet)
  const line = (axis === 'row' ? looks?.rows : looks?.cols)?.find(([id]) => id === like)
  if (line?.[1]) format(null, line[1])
  for (const [r, c, look] of looks?.cells ?? [])
    if ((axis === 'row' ? r : c) === like) format(axis === 'row' ? c : r, look)
  for (const [across, numberFormat] of numberFormats) format(across, { numberFormat })
  return edits
}
