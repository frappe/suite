import type { SavedCopy } from '../../copy'
import { toRuns, type Run } from '../../ids'
import type { Tab } from '../../lists'
import { carry, fromIds, toIds } from '../../refs'
import type { CellRange, ObjectType } from '../../steps'
import type { Session } from '../session'
import type { CellArea, Edit, EditResult, TypedCell } from '../types'
import { isCovered } from './judge'

export interface Mix {
  rows: number
  cols: number
  think: number
  offline: number
  reload: number
  home: number
  count: (people: number) => number
  kinds: Readonly<Record<string, number>>
  isSized?: boolean
}

export interface Spec {
  tab?: string
  row?: number
  col?: number
  text?: string
  count?: number
  height?: number
  width?: number
  isCut?: boolean
  from?: number
  through?: number
  left?: number
  right?: number
  key?: number
  direction?: 'asc' | 'desc'
  work?: (session: Session, tab: Tab) => EditResult | null
}

export interface Act {
  at: number
  kind: string
  luck: number[]
  spec?: Spec
}

export interface PersonScript {
  acts: Act[]
  offline: [from: number, to: number][]
  reloads: number[]
  delay?: number
  isSure?: boolean
}

export interface Script {
  seed: number
  mix: Mix
  people: PersonScript[]
  start: SavedCopy
  newTab: { row: number; col: number }
  hasFaults: boolean
  maxChars?: number
}

const WORDS = [
  'Öberg',
  'Zimmer',
  'Ångström',
  'Aalto',
  'Oslo',
  'Ystad',
  'Vik',
  'Waldo',
  'Åre',
  'Zorn',
]
const TYPED = [
  '5%',
  '$12.5',
  '2026-12-25',
  '12/25/2026',
  '0.30000000000000004',
  'true',
  "'007",
  '1e3',
  '1,234',
  '10:30',
  '12345678901234567890',
  '=0.30000000000000004+A1',
]

const countFor = (most: number) => (people: number) =>
  Math.round(people >= 20 ? most / 4 : people >= 5 ? most / 2 : most)

export const REAL: Mix = {
  rows: 60,
  cols: 8,
  think: 4000,
  offline: 0.05,
  reload: 0.05,
  home: 0.8,
  count: countFor(40),
  kinds: {
    text: 68,
    formula: 10,
    odd: 1.5,
    spill: 0.2,
    block: 1,
    format: 5,
    size: 1,
    copy: 2.5,
    paste: 2.5,
    undo: 3,
    redo: 0.4,
    insert: 1.2,
    insertText: 0.3,
    delete: 0.6,
    insertCol: 0.15,
    deleteCol: 0.1,
    sort: 0.4,
    move: 0.2,
    put: 1.2,
    addTab: 0.15,
    deleteTab: 0.05,
    renameTab: 0.1,
    copyTab: 0.05,
    moveTab: 0.05,
    name: 0.1,
  },
}

export const HARSH: Mix = {
  rows: 12,
  cols: 6,
  think: 1500,
  offline: 0.3,
  reload: 0.25,
  home: 0,
  count: countFor(30),
  kinds: {
    text: 24,
    formula: 18,
    odd: 2,
    spill: 1,
    block: 2,
    format: 6,
    size: 2,
    copy: 4,
    paste: 5,
    undo: 14,
    redo: 4,
    insert: 5,
    insertText: 2,
    delete: 5,
    insertCol: 1.5,
    deleteCol: 1.5,
    sort: 5,
    move: 3,
    put: 5,
    addTab: 1,
    deleteTab: 1.5,
    renameTab: 1.5,
    copyTab: 0.7,
    moveTab: 0.7,
    name: 1.5,
    load: 0.3,
  },
}

export const SIZED: Mix = {
  ...HARSH,
  isSized: true,
  kinds: { ...HARSH.kinds, grow: 3, shrink: 4 },
}

export type Luck = () => number

export function luckOf(seed: number): Luck {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function mixSeeds(...seeds: number[]): number {
  let mixed = 0x811c9dc5
  for (const seed of seeds) mixed = Math.imul(mixed ^ (seed >>> 0), 0x9e3779b1) >>> 0
  return mixed
}

const letters = (col: number) => String.fromCharCode(65 + col)

export function startCopy(
  seed: number,
  { rows, cols, isSized }: Mix,
  rowsMade = rows + 4,
): SavedCopy {
  const luck = luckOf(mixSeeds(seed, 1))
  const number = () => String(1 + Math.floor(luck() * 60))
  const word = () => WORDS[Math.floor(luck() * WORDS.length)] ?? ''
  const main = Array.from({ length: rows }, (_, i): [string, string[]] => {
    const n = i + 1
    const sum = luck() < 0.25 ? `=SUM(A${Math.max(1, n - 3)}:A${n})` : ''
    const other = luck() < 0.2 ? `=Data!A${1 + Math.floor(luck() * 6)}*2` : ''
    return [`0.${n}`, [number(), number(), word(), `=A${n}+B${n}`, sum, other]]
  })
  const data = Array.from({ length: 6 }, (_, i): [string, string[]] => [
    `0.${i + 1}`,
    [number(), number(), i === 5 ? '=SUM(A1:A5)' : `=Main!A${i + 1}`],
  ])
  const line = (count: number): [number, number, number, 1][] => [[0, 1, count, 1]]
  return {
    head: {
      schema: 1,
      engine: '0.9.0',
      rev: 0,
      cells: 0,
      locale: 'en',
      names: [{ name: 'Rate', formula: 'Data!$B$2' }],
      styles: [null],
      tabs: [
        {
          id: '0.1',
          name: 'Main',
          alive: 1,
          rows: line(isSized ? rowsMade + Math.min(rowsMade, 1000) : rowsMade),
          cols: line(isSized ? (cols + 3) * 2 : cols + 3),
          chunks: [['a', main.length]],
          ...(isSized && {
            objects: [['0.1/extent', 'extent', { rows: rowsMade, cols: cols + 3 }]],
          }),
        },
        {
          id: '0.2',
          name: 'Data',
          alive: 1,
          rows: line(Math.max(12, rowsMade - 4)),
          cols: line(6),
          chunks: [['b', data.length]],
        },
      ],
    },
    chunks: { a: { v: 1, rows: main }, b: { v: 1, rows: data } },
  }
}

export function makeScript(seed: number, people: number, mix: Mix, hasFaults = false): Script {
  const luck = luckOf(mixSeeds(seed, 2))
  const kinds = Object.entries(mix.kinds)
  let total = 0
  for (const [, share] of kinds) total += share
  const isBig = people < 20 && mixSeeds(seed, 99) % 4 === 0
  const scripts = Array.from({ length: people }, (): PersonScript => {
    let at = luck() * mix.think
    const acts = Array.from({ length: mix.count(people) }, (): Act => {
      at += -Math.log(1 - luck()) * mix.think
      let left = luck() * total
      const kind = kinds.find(([, share]) => (left -= share) < 0)?.[0] ?? 'text'
      return { at: Math.round(at), kind, luck: Array.from({ length: 14 }, luck) }
    })
    const isOffline = luck() < mix.offline
    const from = Math.round(luck() * at)
    const to = from + 1000 + Math.round(luck() * 7000)
    const reloads = luck() < mix.reload ? [Math.round(luck() * at)] : []
    const isReloadedOffline = isOffline && luck() < mix.reload * 2
    const inBetween = () => Math.round(from + luck() * (to - from))
    if (isReloadedOffline) reloads.push(inBetween(), inBetween())
    return { acts, offline: isOffline ? [[from, to]] : [], reloads }
  })
  return {
    seed,
    mix,
    people: scripts,
    hasFaults,
    start: startCopy(seed, mix, isBig ? 500_000 : undefined),
    newTab: isBig ? { row: 500_000, col: 8192 } : { row: 12, col: 6 },
  }
}

const pick = (luck: number, count: number) =>
  Math.max(0, Math.min(count - 1, Math.floor(luck * count)))

export function act(session: Session, { kind, luck, spec = {} }: Act, at: ActPlace): void {
  const { workbook } = session
  const live = workbook.lists.live()
  const u = (i: number) => luck[i] ?? 0
  const tab = spec.tab
    ? workbook.lists.tab(spec.tab)
    : live[u(0) < 0.8 ? 0 : pick(u(1), live.length)]
  if (!tab) return
  if (kind === 'work') {
    spec.work?.(session, tab)
    return
  }
  const acting = new Acting(session, tab, at, u, spec)
  acting.run(kind)
}

export interface ActPlace {
  mix: Mix
  person: number
  hasFaults: boolean
  copies: number[]
}

class Acting {
  private readonly rowCount: number
  private readonly colCount: number
  private readonly row: number
  private readonly col: number
  private readonly live: Tab[]

  constructor(
    private readonly session: Session,
    private readonly tab: Tab,
    private readonly at: ActPlace,
    private readonly u: (i: number) => number,
    private readonly spec: Spec,
  ) {
    this.live = session.workbook.lists.live()
    const isFirst = tab === this.live[0]
    const [rows, cols] = isFirst ? [at.mix.rows + 3, at.mix.cols + 1] : [8, 4]
    const shown = at.mix.isSized ? session.workbook.shownExtent(tab.id) : null
    this.rowCount = Math.min(tab.rows.length, shown ? Math.min(shown.rows, rows + 9) : rows)
    this.colCount = Math.min(tab.cols.length, shown ? Math.min(shown.cols, cols) : cols)
    this.row = spec.row ?? this.anyRow(u(2))
    this.col = spec.col ?? pick(u(3), this.colCount)
  }

  private anyRow(luck: number): number {
    if (this.u(13) >= this.at.mix.home) return pick(luck, this.rowCount)
    return Math.min(
      this.rowCount - 1,
      (this.at.person * 10 + Math.floor(luck * 10)) % this.rowCount,
    )
  }

  private rowId = (at: number) => this.tab.rows.at(at) ?? ''
  private colId = (at: number) => this.tab.cols.at(at) ?? ''

  private cell(row: number, col: number, text: string): TypedCell {
    return { row: this.rowId(row), col: this.colId(col), text }
  }

  private edit(...edits: Edit[]): void {
    this.session.edit(edits)
  }

  private set(cells: TypedCell[]): void {
    this.edit({ op: 'set', sheet: this.tab.id, cells })
  }

  run(kind: string): void {
    if (this.rowCount < 1 || this.colCount < 1) return
    const { u, tab, spec, row, col, rowCount, colCount } = this
    const isTyping = ['text', 'formula', 'odd', 'spill', 'block'].includes(kind)
    if (isTyping && isCovered(this.session.workbook, tab.id, this.rowId(row), this.colId(col)))
      return
    const sheet = tab.id
    switch (kind) {
      case 'text': {
        const word =
          u(4) < 0.25 ? (WORDS[pick(u(5), WORDS.length)] ?? '') : String(1 + pick(u(5), 99))
        this.set([this.cell(row, col, spec.text ?? (u(4) < 0.08 ? '' : word))])
        return
      }
      case 'formula':
        this.set([this.cell(row, col, spec.text ?? this.formula())])
        return
      case 'odd':
        this.set([this.cell(row, col, TYPED[pick(u(4), TYPED.length)] ?? '')])
        return
      case 'spill':
        this.set([this.cell(row, col, `=A1:A${2 + pick(u(4), 2)}*2`)])
        return
      case 'block': {
        const cells: TypedCell[] = []
        for (let i = row; i < Math.min(rowCount, row + 3); i++)
          for (let j = col; j < Math.min(colCount, col + 2); j++)
            cells.push(this.cell(i, j, u(4) < 0.4 ? '' : String(i * 10 + j)))
        this.set(cells)
        return
      }
      case 'format':
        this.format()
        return
      case 'size': {
        const axis = u(4) < 0.5 ? 'row' : 'col'
        const ids = toRuns([axis === 'row' ? this.rowId(row) : this.colId(col)])
        const set = u(5) < 0.7 ? { size: 20 + pick(u(6), 80) } : { hidden: true }
        this.edit({ op: 'size', sheet, axis, ids, set })
        return
      }
      case 'copy': {
        const height = spec.height ?? (u(4) < 0.7 ? 1 : 2)
        const width = spec.width ?? (u(5) < 0.7 ? 1 : 2)
        if (row + height > rowCount || col + width > colCount) return
        const rows = tab.rows.between(row, row + height - 1)
        const cols = tab.cols.between(col, col + width - 1)
        this.session.copy({ sheet, rows, cols }, spec.isCut ?? u(6) < 0.35)
        return
      }
      case 'paste':
        this.paste()
        return
      case 'undo':
        this.session.undo()
        return
      case 'redo':
        this.session.redo()
        return
      case 'insert':
      case 'insertText':
        this.insert(kind === 'insertText')
        return
      case 'delete': {
        if (rowCount <= 4) return
        const count = Math.min(spec.count ?? 1 + pick(u(5), 2), rowCount - row)
        const ids = tab.rows.between(row, row + count - 1)
        this.edit({ op: 'delete', sheet, axis: 'row', ids })
        return
      }
      case 'insertCol': {
        const ids = this.session.newIds(1)
        if (ids) this.edit({ op: 'insert', sheet, axis: 'col', ids, before: this.colId(col) })
        return
      }
      case 'deleteCol':
        if (colCount > 3)
          this.edit({ op: 'delete', sheet, axis: 'col', ids: tab.cols.between(col, col) })
        return
      case 'move':
        this.move()
        return
      case 'sort':
        this.sort()
        return
      case 'put':
        this.put()
        return
      case 'grow':
        this.grow()
        return
      case 'shrink':
        this.shrink()
        return
      case 'name':
        this.name()
        return
      case 'load':
        this.edit({ op: 'load', rev: this.at.copies[pick(u(4), this.at.copies.length)] ?? 0 })
        return
      default:
        this.changeTab(kind)
    }
  }

  private formula(): string {
    const { u, colCount, row, col, live } = this
    const a = letters(pick(u(4), colCount)) + (1 + this.anyRow(u(5)))
    const b = letters(pick(u(6), colCount)) + (1 + this.anyRow(u(7)))
    const other = (live[pick(u(8), live.length)]?.name ?? '').replace(/'/g, "''")
    const formulas = [
      `=${a}*2`,
      `=${a}+${b}`,
      `=SUM(${a}:${b})`,
      `=$${a}+1`,
      `='${other}'!${a}*2`,
      `=SUM('${other}'!${a}:${b})`,
      '=Rate*2',
      `=SUM(${letters(pick(u(4), colCount))}:${letters(pick(u(4), colCount))})`,
      `=${letters(col)}${row || 2}+1`,
    ]
    return formulas[pick(u(9), formulas.length)] ?? ''
  }

  private format(): void {
    const { u, row, col, tab, rowCount } = this
    const isBold = u(4) < 0.5
    const set = isBold
      ? { bold: u(5) < 0.5 }
      : { backgroundColor: ['#f00', '#0f0', '#00f'][pick(u(5), 3)] ?? '' }
    const rows = tab.rows.between(row, Math.min(rowCount - 1, row + 1))
    const cols = tab.cols.between(col, col)
    const range: [Run[] | null, Run[] | null] =
      u(6) < 0.15 ? [null, cols] : u(6) < 0.25 ? [rows, null] : [rows, cols]
    this.edit({ op: 'format', sheet: tab.id, ranges: [range], set })
  }

  private paste(): void {
    const { session, tab, row, col } = this
    const copied = session.copied()
    if (!copied) return
    const { area, isCut, texts } = copied
    const to = { sheet: tab.id, row: this.rowId(row), col: this.colId(col) }
    if (isCut) {
      this.edit({ op: 'moveCells', from: area, to })
      session.copy({ ...area, sheet: '' })
      return
    }
    const { lists } = session.workbook
    const source = lists.tab(area.sheet)
    const [firstRow, firstCol] = firstOf(area)
    if (!source) return
    const by = {
      rows: row - source.rows.pos(firstRow),
      cols: col - source.cols.pos(firstCol),
      to: tab.id,
    }
    const cells = texts.flatMap((line, i) =>
      line.map((text, j) => {
        const ids = carry(toIds(text, area.sheet, lists), area.sheet, lists, by)
        return this.cell(row + i, col + j, fromIds(ids, tab.id, lists))
      }),
    )
    if (cells.every((cell) => cell.row && cell.col)) this.set(cells)
  }

  private insert(hasText: boolean): void {
    const { u, tab, spec, row } = this
    const count = this.at.hasFaults && u(5) < 0.25 ? 3 : 1 + pick(u(5), 2)
    const ids = this.session.newIds(spec.count ?? count)
    if (!ids) return
    const end = tab.rows.at(this.session.workbook.savedExtent(tab.id).rows) ?? null
    const before = u(6) < 0.1 && spec.row === undefined ? end : this.rowId(row)
    const insert: Edit = { op: 'insert', sheet: tab.id, axis: 'row', ids, before }
    if (!hasText) {
      this.edit(insert)
      return
    }
    const id = `${ids[0]}.${ids[1]}`
    const cells = [
      { row: id, col: this.colId(0), text: String(pick(u(7), 99)) },
      { row: id, col: this.colId(1), text: `=A${1 + this.anyRow(u(8))}*3` },
    ]
    this.edit(insert, { op: 'set', sheet: tab.id, cells })
  }

  private move(): void {
    const { u, tab, row, col, rowCount, colCount } = this
    const isRow = u(7) < 0.8
    const [from, count] = isRow ? [row, Math.min(1 + pick(u(5), 2), rowCount - row)] : [col, 1]
    const to = isRow ? this.anyRow(u(6)) : pick(u(6), colCount)
    if (to >= from && to <= from + count) return
    const line = isRow ? tab.rows : tab.cols
    const ids = line.between(from, from + count - 1)
    const axis = isRow ? 'row' : 'col'
    this.edit({ op: 'move', sheet: tab.id, axis, ids, before: line.at(to) })
  }

  private sort(): void {
    const { u, tab, spec, rowCount, colCount } = this
    if (rowCount < 3) return
    const isWhole = u(4) < 0.5
    const from = spec.from ?? (isWhole ? 0 : pick(u(5), rowCount - 2))
    const through =
      spec.through ?? (isWhole ? rowCount - 1 : from + 1 + pick(u(6), rowCount - from - 1))
    const left = spec.left ?? (isWhole ? 0 : pick(u(7), colCount - 1))
    const right = spec.right ?? (isWhole ? colCount - 1 : left + pick(u(8), colCount - left))
    const key = spec.key ?? left + pick(u(9), right - left + 1)
    const direction = spec.direction ?? (u(10) < 0.5 ? 'asc' : 'desc')
    this.edit({
      op: 'sort',
      sheet: tab.id,
      rows: tab.rows.between(from, through),
      cols: tab.cols.between(left, right),
      by: [{ col: this.colId(key), direction }],
    })
  }

  private grow(): void {
    const { u, tab } = this
    const { rows, cols } = this.session.workbook.shownExtent(tab.id)
    const value = { rows: rows + 1 + pick(u(5), 5), cols: cols + (u(6) < 0.3 ? 1 : 0) }
    this.edit({ op: 'put', sheet: tab.id, type: 'extent', id: `${tab.id}/extent`, value })
  }

  private shrink(): void {
    const { u, tab, row, col } = this
    const { rows, cols } = this.session.workbook.shownExtent(tab.id)
    const isCol = u(5) < 0.3
    const [line, end, from] = isCol ? [tab.cols, cols, col] : [tab.rows, rows, row]
    const start = u(6) < 0.5 ? Math.max(1, from) : Math.max(1, end - 1 - pick(u(7), 2))
    const ids = line.between(start, end - 1)
    if (ids.length) this.edit({ op: 'delete', sheet: tab.id, axis: isCol ? 'col' : 'row', ids })
  }

  private put(): void {
    const { u, tab, row, col, rowCount, colCount } = this
    const { workbook } = this.session
    const types: ObjectType[] = ['merge', 'chart', 'condFormat', 'comment', 'freeze']
    const type = types[pick(u(4), types.length)] ?? 'chart'
    const held = workbook
      .objects(tab.id)
      .filter(([, kind, { range }]) => kind === type && (!range || workbook.range(tab.id, range)))
    const title = `t${pick(u(8), 99)}`
    const old = held.length && u(5) < 0.6 ? held[pick(u(6), held.length)] : undefined
    if (old) {
      const [id, , value] = old
      this.edit({
        op: 'put',
        sheet: tab.id,
        type,
        id,
        value: u(7) < 0.4 ? null : { ...value, title },
      })
      return
    }
    const ids = this.session.newIds(1)
    if (!ids) return
    const isOne = type === 'comment'
    const lastRow = isOne ? row : Math.min(rowCount - 1, row + 1)
    const lastCol = isOne ? col : Math.min(colCount - 1, col + (type === 'merge' ? 1 : 2))
    const range: CellRange = [
      this.rowId(row),
      this.colId(col),
      this.rowId(lastRow),
      this.colId(lastCol),
    ]
    const base = type === 'freeze' ? { rows: row, cols: col, title } : { range, title }
    const value =
      type === 'condFormat' ? { ...base, formula: `=${letters(col)}${row + 1}>5` } : base
    this.edit({ op: 'put', sheet: tab.id, type, id: `${ids[0]}.${ids[1]}`, value })
  }

  private name(): void {
    const { u, tab, row, col } = this
    const names = this.session.workbook.names()
    const old = names.length && u(4) < 0.6 ? names[pick(u(5), names.length)] : undefined
    if (old && u(6) < 0.3) {
      this.edit({ op: 'name', name: old.name, formula: null })
      return
    }
    if (old && u(6) < 0.6) {
      const to = ['Tax', 'Fee', 'Total_1'][pick(u(7), 3)] ?? 'Tax'
      this.edit({ op: 'name', name: old.name, to, formula: old.formula })
      return
    }
    const name = ['Tax', 'Fee', 'Rate'][pick(u(5), 3)] ?? 'Tax'
    const sheet = tab.name.replace(/'/g, "''")
    this.edit({ op: 'name', name, formula: `'${sheet}'!$${letters(col)}$${row + 1}` })
  }

  private changeTab(kind: string): void {
    const { u, tab, spec, live } = this
    const other = live[pick(u(4), live.length)]
    if (kind === 'addTab' || kind === 'copyTab') {
      const ids = live.length < 5 ? this.session.newIds(1) : null
      if (!ids) return
      const made = {
        op: 'tab' as const,
        sheet: `${ids[0]}.${ids[1]}`,
        before: null,
        mayRename: true,
      }
      if (kind === 'addTab') this.edit({ ...made, do: 'add', name: `Sheet${live.length + 1}` })
      else this.edit({ ...made, do: 'duplicate', from: tab.id, name: `${tab.name} (2)` })
    } else if (kind === 'deleteTab') {
      const gone = spec.tab ? tab : live[1 + pick(u(4), live.length - 1)]
      if (gone && live.length > 1) this.edit({ op: 'tab', do: 'delete', sheet: gone.id })
    } else if (kind === 'renameTab') {
      const names = ['Costs', 'My Data', "it's", 'Budget 2', 'Q1', 'main']
      const name = spec.text ?? names[pick(u(4), names.length)] ?? 'Costs'
      this.edit({ op: 'tab', do: 'rename', sheet: tab.id, name })
    } else if (kind === 'moveTab' && live.length > 1)
      this.edit({
        op: 'tab',
        do: 'move',
        sheet: tab.id,
        before: other && other.id !== tab.id ? other.id : null,
      })
  }
}

function firstOf({ rows, cols }: CellArea): [string, string] {
  const id = (run: Run | undefined) => (run ? `${run[0]}.${run[1]}` : '')
  return [id(rows[0]), id(cols[0])]
}
