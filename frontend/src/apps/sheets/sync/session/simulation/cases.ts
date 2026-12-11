import type { Axis, Run } from '../../ids'
import type { Tab } from '../../lists'
import type { Session } from '../session'
import type { Edit, EditResult } from '../types'
import {
  HARSH,
  SIZED,
  startCopy,
  type Act,
  type PersonScript,
  type Script,
  type Spec,
} from './people'
import { World, type Extra, type Result } from './world'

const LUCK = Array.from({ length: 14 }, () => 0)

export const did = (at: number, kind: string, spec: Spec = {}): Act => ({
  at,
  kind,
  luck: LUCK,
  spec,
})
const doing = (at: number, work: (session: Session, tab: Tab) => EditResult | null): Act =>
  did(at, 'work', { work })
export const type = (at: number, row: number, col: number, text: string, tab?: string): Act =>
  did(at, 'text', tab ? { row, col, text, tab } : { row, col, text })
export const edit = (
  at: number,
  make: (session: Session, tab: Tab) => Edit | readonly Edit[],
): Act => doing(at, (session, tab) => session.edit(make(session, tab)))
export const person = (acts: Act[], more: Partial<PersonScript> = {}): PersonScript => ({
  delay: 20,
  isSure: true,
  offline: [],
  reloads: [],
  ...more,
  acts,
})

export const insertAt =
  (before: string | null, count = 1) =>
  (session: Session, tab: Tab): Edit => {
    const ids: Run = session.newIds(count) ?? [0, 0, count]
    return { op: 'insert', sheet: tab.id, axis: 'row', ids, before }
  }
export const insertTyped =
  (before: string, text: string) =>
  (session: Session, tab: Tab): Edit[] => {
    const insert = insertAt(before)(session, tab)
    const row = 'ids' in insert ? `${insert.ids[0]}.${insert.ids[1]}` : ''
    return [insert, { op: 'set', sheet: tab.id, cells: [{ row, col: '0.1', text }] }]
  }

export const all = { from: 0, through: 11, left: 0, right: 5, key: 0, direction: 'asc' as const }
const fillColumnA = (_: Session, tab: Tab): Edit => ({
  op: 'set',
  sheet: tab.id,
  cells: Array.from({ length: 10 }, (_, i) => ({
    row: `0.${i + 1}`,
    col: '0.1',
    text: 'x'.repeat(500),
  })),
})
const deleteLines =
  (axis: Axis, from: number, through: number) =>
  (_: Session, tab: Tab): Edit => ({
    op: 'delete',
    sheet: tab.id,
    axis,
    ids: (axis === 'row' ? tab.rows : tab.cols).between(from, through),
  })
const deleteRows = (from: number, through: number) => deleteLines('row', from, through)
const addLines =
  (axis: Axis, count: number) =>
  (session: Session, tab: Tab): Edit => {
    const { rows, cols } = session.workbook.shownExtent(tab.id)
    return {
      op: 'put',
      sheet: tab.id,
      type: 'extent',
      id: `${tab.id}/extent`,
      value: axis === 'row' ? { rows: rows + count, cols } : { rows, cols: cols + count },
    }
  }
const addRows = (count: number) => addLines('row', count)
const rowsOf = ({ sizes }: Result) => sizes.Main?.rows

function sizeAfterEachStep(
  people: PersonScript[],
  sizes: number[],
  rows?: number,
  axis: Axis = 'row',
): Case {
  const field = axis === 'row' ? 'rows' : 'cols'
  const seen: (number | undefined)[] = []
  const look = (step: number) =>
    doing(1500 + step * 1000, (session, tab) => {
      seen[step] = session.workbook.savedExtent(tab.id)[field]
      return null
    })
  return {
    isSized: true,
    ...(rows && { rows }),
    people: [...people, person(sizes.map((_, step) => look(step)))],
    check: (result) =>
      sizes.every((size, step) => seen[step] === size) &&
      result.sizes.Main?.[field] === sizes.at(-1),
  }
}

const aroundEmptySheet = (axis: Axis, count: number, sizes: number[]) =>
  sizeAfterEachStep(
    [
      person([edit(1000, deleteLines(axis, 0, count - 1)), did(6000, 'undo')]),
      person([
        edit(2000, addLines(axis, 5)),
        did(3000, 'undo'),
        did(4000, 'redo'),
        did(5000, 'undo'),
        edit(7000, addLines(axis, 3)),
        did(8000, 'undo'),
      ]),
    ],
    sizes,
    undefined,
    axis,
  )
const redoAfterSheetCameBack = (axis: Axis, count: number, sizes: number[]) =>
  sizeAfterEachStep(
    [
      person([edit(1000, deleteLines(axis, 0, count - 1)), did(4000, 'undo')]),
      person([
        edit(2000, addLines(axis, 5)),
        did(3000, 'undo'),
        did(5000, 'redo'),
        did(6000, 'undo'),
      ]),
    ],
    sizes,
    undefined,
    axis,
  )
const redoAcrossEmptying = (axis: Axis, count: number, sizes: number[]) =>
  sizeAfterEachStep(
    [
      person([
        edit(1000, addLines(axis, 5)),
        did(2000, 'undo'),
        did(4000, 'redo'),
        did(5000, 'undo'),
        did(7000, 'redo'),
        did(8000, 'undo'),
      ]),
      person([edit(3000, deleteLines(axis, 0, count - 1)), did(6000, 'undo')]),
    ],
    sizes,
    undefined,
    axis,
  )

export const isTold = ({ notices }: Result, who: number, kind: string) =>
  notices.some((notice) => notice.who === who && notice.kind === kind)

export interface Case {
  people: PersonScript[]
  extras?: Extra[]
  hasFaults?: boolean
  isBig?: boolean
  isSized?: boolean
  rows?: number
  maxChars?: number
  check: (result: Result) => unknown
}

const CASES = {
  'text typed where a formula spilled stays, also in a browser that had not recalculated': {
    people: [person([type(1000, 0, 6, '=A1:A3*2')]), person([type(1500, 1, 6, 'x')]), person([])],
    check: ({ texts, shown }) => texts['Main!G2'] === 'x' && shown['Main!G1'] === '#SPILL!',
  },
  'two people add a tab with the same name': {
    people: [person([did(1000, 'addTab')]), person([did(1001, 'addTab')])],
    check: ({ tabs }) => tabs.length === 4 && new Set(tabs).size === 4,
  },
  'two people delete the last two tabs': {
    people: [
      person([did(1000, 'deleteTab', { tab: '0.1' })]),
      person([did(1001, 'deleteTab', { tab: '0.2' })]),
    ],
    check: (result) =>
      result.tabs.length === 1 && [0, 1].some((who) => isTold(result, who, 'last-tab')),
  },
  'a save whose answer is lost in a reload is saved once': {
    people: [person([type(1000, 0, 0, 'kept')], { delay: 50, reloads: [1060] }), person([])],
    check: ({ texts, world }) => texts['Main!A1'] === 'kept' && world.server.head === 1,
  },
  'undo of a deleted column: formulas that used it work again': {
    people: [person([did(1000, 'deleteCol', { col: 1 }), did(1500, 'undo')]), person([])],
    check: ({ texts }) => texts['Main!D1'] === '=A1+B1' && texts['Data!C1'] === '=Main!A1',
  },
  'undo of a deleted tab: its contents and the formulas that used it': {
    people: [
      person([
        type(800, 0, 6, '=SUM(Data!A1:B3)'),
        did(1000, 'deleteTab', { tab: '0.2' }),
        did(1500, 'undo'),
      ]),
      person([]),
    ],
    check: ({ texts }) =>
      texts['Main!G1'] === '=SUM(Data!A1:B3)' && texts['Data!C6'] === '=SUM(A1:A5)',
  },
  'undo of a new tab someone typed in': {
    people: [
      person([did(1000, 'addTab'), did(1500, 'undo')], { delay: 60 }),
      person([type(1505, 0, 0, 'mine', '1.1')], { delay: 10 }),
    ],
    check: ({ tabs, texts }) => tabs.length === 3 && Object.values(texts).includes('mine'),
  },
  'text that starts with + is a formula too': {
    people: [
      person([type(1000, 0, 6, '=A5*2'), type(1001, 1, 6, '+A5*2')], { delay: 50 }),
      person([edit(1000, insertAt('0.3'))], { delay: 5 }),
    ],
    check: ({ texts }) => texts['Main!G1'] === '=A6*2',
  },
  'copy =$A$5*2, see a row insert, then paste': {
    people: [
      person([
        type(900, 1, 2, '=$A$5*2'),
        did(1200, 'copy', { row: 1, col: 2, height: 1, width: 1, isCut: false }),
        did(2000, 'paste', { row: 9, col: 6 }),
      ]),
      person([edit(1500, insertAt('0.4'))]),
    ],
    check: ({ texts }) => texts['Main!G10'] === '=$A$6*2',
  },
  'a cut whose target someone just filled keeps its source': {
    people: [
      person(
        [
          did(1000, 'copy', { row: 1, col: 0, height: 1, width: 1, isCut: true }),
          did(2000, 'paste', { row: 9, col: 6 }),
        ],
        { delay: 60 },
      ),
      person([type(2005, 9, 6, 'first')], { delay: 5 }),
    ],
    check: (result) =>
      result.texts['Main!G10'] === 'first' &&
      result.texts['Main!A2'] &&
      result.texts['Main!D2'] === '=A2+B2' &&
      isTold(result, 0, 'changed'),
  },
  'cells cut onto a place that overlaps them move whole': {
    people: [
      person([
        type(500, 0, 6, 'a'),
        type(700, 1, 6, 'b'),
        type(900, 5, 6, '=G1&G2'),
        did(1000, 'copy', { row: 0, col: 6, height: 2, width: 1, isCut: true }),
        did(1500, 'paste', { row: 1, col: 6 }),
      ]),
      person([]),
    ],
    check: ({ texts }) =>
      !texts['Main!G1'] &&
      texts['Main!G2'] === 'a' &&
      texts['Main!G3'] === 'b' &&
      texts['Main!G6'] === '=G2&G3',
  },
  'an insert past the grid limit is refused': {
    isBig: true,
    people: [person([edit(1000, insertAt(null, 600_000))]), person([])],
    check: (result) => result.world.server.head === 0 && isTold(result, 0, 'grid-full'),
  },
  'a sort and a merge at the same moment': {
    people: [
      person([did(1000, 'sort', all)], { delay: 60 }),
      person(
        [
          edit(1001, (_, { id }) => ({
            op: 'put',
            sheet: id,
            type: 'merge',
            id: '2.9',
            value: { range: ['0.3', '0.1', '0.4', '0.1'] },
          })),
        ],
        { delay: 5 },
      ),
    ],
    check: (result) => isTold(result, 0, 'sort-merged'),
  },
  'a column goes in beside a formula that fills its row, seen by one browser only': {
    people: [
      person([
        type(1000, 8, 0, '=1:1*2', '0.2'),
        did(2000, 'insertCol', { col: 1, tab: '0.2' }),
        type(2600, 0, 3, 'after', '0.2'),
      ]),
      person([]),
    ],
    check: ({ texts }) => texts['Data!A9'] === '=1:1*2' && texts['Data!D1'] === 'after',
  },
  'IronCalc refuses a change that the server accepted': {
    hasFaults: true,
    people: [
      person([edit(1000, insertAt('0.3', 3)), type(4000, 0, 0, 'later')]),
      person([type(1010, 1, 1, 'during'), type(1400, 1, 6, '=A5*2')]),
      person([edit(5000, insertAt('0.3'))]),
    ],
    check: (result) =>
      result.texts['Main!B2'] === 'during' &&
      result.texts['Main!A1'] === 'later' &&
      isTold(result, 0, 'refused'),
  },
  'the author of a change that IronCalc refuses reloads before it is taken back': {
    hasFaults: true,
    people: [person([edit(1000, insertAt('0.3', 3))], { reloads: [1100] }), person([])],
    check: (result) => isTold(result, 0, 'refused'),
  },
  'the name of a deleted tab was taken before the undo': {
    people: [
      person(
        [type(500, 0, 6, '=Data!A1'), did(1000, 'deleteTab', { tab: '0.2' }), did(2000, 'undo')],
        {
          delay: 40,
        },
      ),
      person([did(1990, 'renameTab', { tab: '0.1', text: 'data' })], { delay: 5 }),
    ],
    check: ({ tabs, texts }) => tabs.length === 2 && texts['data!G1'] === "='Data (2)'!A1",
  },
  'a row that a restored version already brought back': {
    people: [
      person([did(1000, 'delete', { row: 3, count: 1 }), did(2000, 'undo')], { delay: 60 }),
      person([edit(1980, () => ({ op: 'load', rev: 0 })), type(2030, 3, 0, '77')], { delay: 5 }),
    ],
    check: (result) => result.texts['Main!A4'] === '77' && isTold(result, 0, 'cant-undo'),
  },
  'a sheet trimmed to its last change still takes edits': {
    people: [
      person([type(1000, 0, 0, 'old'), type(3000, 1, 0, 'b')]),
      person([type(3001, 2, 0, 'c')]),
    ],
    extras: [{ at: 2000, work: trim }],
    check: ({ texts }) => texts['Main!A2'] === 'b' && texts['Main!A3'] === 'c',
  },
  'offline longer than the changes are kept': {
    people: [
      person([type(1000, 0, 0, 'mine')], { offline: [[500, 9000]] }),
      person([type(1500, 1, 0, 'x'), type(1800, 2, 0, 'y')]),
    ],
    extras: [{ at: 4000, work: trim }],
    check: (result) => isTold(result, 0, 'too-old') && result.texts['Main!A1'] !== 'mine',
  },
  'unsent before a reload, and typed again after it': {
    people: [
      person([type(1000, 0, 0, 'x'), type(1800, 0, 0, 'y')], { reloads: [1010], delay: 40 }),
      person([edit(995, insertAt('0.6'))], { delay: 5 }),
    ],
    check: ({ texts }) => texts['Main!A1'] === 'y',
  },
  'undo of "insert a row and type" after a colleague changed the text': {
    people: [
      person([edit(1000, insertTyped('0.3', 'a')), did(2500, 'undo')]),
      person([type(1800, 2, 0, 'b')]),
    ],
    check: (result) => result.texts['Main!A3'] === 'b' && isTold(result, 0, 'cant-undo'),
  },
  'tab names that differ only in case': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.1', text: 'ÉTÉ' })], { delay: 5 }),
      person([did(1000, 'renameTab', { tab: '0.2', text: 'été' })], { delay: 60 }),
    ],
    check: (result) =>
      isTold(result, 1, 'name-taken') &&
      result.tabs.includes('ÉTÉ') &&
      result.tabs.includes('Data'),
  },
  'undo a row delete after others inserted, renamed, deleted and sorted': {
    people: [
      person([
        type(500, 0, 6, '=SUM(A3:A8)'),
        type(600, 0, 4, '=Main!A5*2', '0.2'),
        did(1000, 'delete', { row: 4, count: 1 }),
        did(6000, 'undo'),
      ]),
      person([
        edit(2000, insertAt('0.2', 2)),
        did(2600, 'renameTab', { tab: '0.1', text: 'Costs' }),
        did(3200, 'delete', { row: 9, count: 1 }),
        did(3800, 'insertCol', { col: 0 }),
        did(4400, 'sort', { ...all, from: 8, left: 1, right: 6, key: 1 }),
      ]),
    ],
    check: ({ texts }) =>
      texts['Costs!H1'] === '=SUM(B5:B10)' &&
      texts['Data!E1'] === '=Costs!B7*2' &&
      texts['Costs!E7'] === '=B7+C7',
  },
  'two people delete, then both undo: a formula that used both': {
    people: [
      person([
        type(500, 0, 6, '=A5+A7'),
        did(1000, 'delete', { row: 4, count: 1 }),
        did(3000, 'undo'),
      ]),
      person([did(2000, 'delete', { row: 5, count: 1 }), did(4000, 'undo')]),
    ],
    check: ({ texts }) => texts['Main!G1'] === '=A5+A7',
  },
  'a row and a column delete cross, both undone': {
    people: [
      person([
        type(500, 3, 2, 'corner'),
        did(1000, 'delete', { row: 3, count: 1 }),
        did(3000, 'undo'),
      ]),
      person([did(2000, 'deleteCol', { col: 2 }), did(4000, 'undo')]),
    ],
    check: ({ texts }) => texts['Main!C4'] === 'corner',
  },
  'an edit to a row that a sort moved at the same moment': {
    people: [
      person([type(500, 0, 0, '99'), did(1000, 'sort', all)], { delay: 5 }),
      person([type(1000, 0, 2, 'note')], { delay: 60 }),
    ],
    check: ({ texts }) => texts['Main!C12'] === 'note',
  },
  'a note beside a table that is being sorted stays beside its row': {
    people: [
      person([type(500, 0, 0, '99'), did(1000, 'sort', all)], { delay: 5 }),
      person([type(1000, 0, 7, 'note')], { delay: 60 }),
    ],
    check: ({ texts }) => texts['Main!H12'] === 'note',
  },
  'delete a row while someone sorts': {
    people: [
      person([type(500, 0, 2, 'gone'), type(700, 0, 0, '99'), did(1000, 'sort', all)], {
        delay: 5,
      }),
      person([did(1000, 'delete', { row: 0, count: 1 })], { delay: 60 }),
    ],
    check: ({ texts }) => !Object.values(texts).includes('gone'),
  },
  'undo of a sort after a row on another tab was deleted': {
    people: [
      person(
        [type(500, 5, 6, '=Data!A5*2'), did(1000, 'sort', { ...all, right: 6 }), did(2000, 'undo')],
        { delay: 60 },
      ),
      person([did(2000, 'delete', { tab: '0.2', row: 1, count: 1 })], { delay: 5 }),
    ],
    check: ({ texts }) => texts['Main!G6'] === '=Data!A4*2',
  },
  'an edit to a row someone deleted': {
    people: [
      person([did(1000, 'delete', { row: 3, count: 1 })], { delay: 5 }),
      person([type(1000, 3, 0, 'lost?')], { delay: 60 }),
    ],
    check: (result) => isTold(result, 1, 'gone'),
  },
  'a cut offline from a tab that is deleted meanwhile': {
    people: [
      person(
        [
          did(1500, 'copy', { tab: '0.2', row: 0, col: 0, height: 1, width: 1, isCut: true }),
          did(2000, 'paste', { row: 9, col: 6 }),
          type(2500, 10, 6, 'after'),
        ],
        { offline: [[1000, 5000]] },
      ),
      person([did(3000, 'deleteTab', { tab: '0.2' })]),
    ],
    check: ({ texts }) => texts['Main!G10'] && texts['Main!G11'] === 'after',
  },
  'text typed into a row just before someone deletes it': {
    people: [
      person([did(1000, 'delete', { row: 3, count: 1 })], { delay: 60 }),
      person([type(1000, 3, 0, 'new')], { delay: 5 }),
    ],
    check: (result) => isTold(result, 1, 'deleted'),
  },
  'text a reloaded browser had saved, hidden by a merge made offline': {
    people: [
      person(
        [
          edit(1000, (_, tab) => ({
            op: 'put',
            sheet: tab.id,
            type: 'merge',
            id: '9.1',
            value: { range: ['0.3', '0.6', '0.4', '0.7'] },
          })),
        ],
        { offline: [[900, 4000]] },
      ),
      person([did(1200, 'sort', { ...all, right: 6 }), type(1500, 3, 6, 'mine')], {
        reloads: [2500],
      }),
    ],
    check: (result) => isTold(result, 1, 'covered'),
  },
  'a sort while someone types in its range': {
    people: [
      person([did(1000, 'sort', all)], { delay: 60 }),
      person([type(1001, 5, 0, '0')], { delay: 5 }),
    ],
    check: ({ texts }) => texts['Main!A1'] === '0',
  },
  'a sort puts words, numbers and blanks in order, whatever is beside them': {
    people: [
      person([
        type(500, 0, 6, '5'),
        type(700, 2, 6, 'word'),
        type(900, 3, 6, '30'),
        did(1500, 'sort', { ...all, through: 3, left: 6, right: 6, key: 6, direction: 'desc' }),
      ]),
      person([]),
    ],
    check: ({ texts }) =>
      texts['Main!G1'] === 'word' &&
      texts['Main!G2'] === '30' &&
      texts['Main!G3'] === '5' &&
      !texts['Main!G4'],
  },
  'cells cut from a tab that is waiting to be sorted': {
    people: [
      person(
        [
          type(1000, 0, 6, 'on its way'),
          did(1010, 'sort', { ...all, tab: '0.2', through: 4, right: 1 }),
          did(1020, 'copy', { tab: '0.2', row: 1, col: 0, height: 1, width: 1, isCut: true }),
          did(1030, 'paste', { row: 5, col: 6 }),
        ],
        { delay: 200 },
      ),
      person([]),
    ],
    check: ({ shown }) => shown['Main!G6'],
  },
  'undo of a row insert that is still on its way leaves what was typed after it': {
    people: [
      person([edit(1000, insertAt('0.3')), did(1010, 'undo'), type(1020, 0, 6, 'kept')], {
        delay: 200,
      }),
      person([]),
    ],
    check: ({ texts, world }) => texts['Main!G1'] === 'kept' && world.server.head === 3,
  },
  'undo of a change that is then refused undoes nothing else': {
    people: [
      person(
        [
          type(500, 0, 6, 'kept'),
          did(1500, 'renameTab', { tab: '0.1', text: 'Data' }),
          did(1510, 'undo'),
        ],
        { delay: 200 },
      ),
      person([type(3000, 1, 6, 'x')]),
    ],
    check: ({ texts }) => texts['Main!G1'] === 'kept',
  },
  "'007 stays text when a row is added above it": {
    people: [person([type(1000, 5, 6, "'007"), edit(2000, insertAt('0.1'))]), person([])],
    check: ({ texts, shown }) => texts['Main!G7'] === "'007" && shown['Main!G7'] === '007',
  },
  'typing right after adding a row waits for it and lands where it was meant': {
    people: [
      person([edit(1000, insertAt('0.3')), type(1001, 4, 6, '=A6*2')], { delay: 200 }),
      person([]),
    ],
    check: ({ texts }) => texts['Main!G6'] === '=A7*2',
  },
  'undo of a change that was never sent, and of one whose answer is on its way': {
    people: [
      person([type(1000, 0, 6, 'on its way'), did(1010, 'undo'), type(1020, 0, 6, 'kept')], {
        delay: 60,
      }),
      person([type(2000, 1, 6, 'offline'), did(2100, 'undo')], { offline: [[1900, 3000]] }),
    ],
    check: ({ texts }) => texts['Main!G1'] === 'kept' && !texts['Main!G2'],
  },
  'text typed over a change that is refused as too large is kept': {
    maxChars: 4000,
    people: [
      person([edit(1000, fillColumnA), type(1001, 2, 0, 'mine'), type(1002, 0, 1, 'later')], {
        delay: 200,
        reloads: [3000],
      }),
      person([]),
    ],
    check: (result) =>
      result.texts['Main!A3'] === 'mine' &&
      result.texts['Main!B1'] === 'later' &&
      isTold(result, 0, 'too-large') &&
      !isTold(result, 0, 'changed'),
  },
  'text typed over a change refused as too large, after someone else typed there': {
    maxChars: 4000,
    people: [
      person([edit(1000, fillColumnA), type(1001, 2, 0, 'mine')], { delay: 200 }),
      person([type(1001, 2, 0, 'theirs')], { delay: 5 }),
    ],
    check: (result) =>
      result.texts['Main!A3'] === 'theirs' &&
      isTold(result, 0, 'too-large') &&
      isTold(result, 0, 'changed'),
  },
  'text typed offline over a change that is refused as too large is kept': {
    maxChars: 4000,
    people: [
      person([edit(1000, fillColumnA), type(1001, 2, 0, 'mine'), type(1002, 0, 1, 'later')], {
        offline: [[900, 3000]],
      }),
      person([]),
    ],
    check: (result) =>
      result.texts['Main!A3'] === 'mine' &&
      result.texts['Main!B1'] === 'later' &&
      isTold(result, 0, 'too-large') &&
      !isTold(result, 0, 'changed'),
  },
  'two people rename one tab at the same moment': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.1', text: 'First' })], { delay: 5 }),
      person([did(1000, 'renameTab', { tab: '0.1', text: 'Second' })], { delay: 60 }),
    ],
    check: (result) => result.tabs.includes('First') && isTold(result, 1, 'renamed'),
  },
  'end rows deleted while someone types in them': {
    isSized: true,
    people: [person([edit(1000, deleteRows(13, 15))]), person([type(1001, 14, 0, 'late')])],
    check: (result) => rowsOf(result) === 13 && !Object.values(result.texts).includes('late'),
  },
  'end rows deleted while someone pastes into them': {
    isSized: true,
    people: [
      person([edit(1000, deleteRows(12, 15))], { delay: 60 }),
      person(
        [
          did(500, 'copy', { row: 0, col: 0, height: 2, width: 2, isCut: false }),
          did(1001, 'paste', { row: 13, col: 0 }),
        ],
        { delay: 5 },
      ),
    ],
    check: (result) => rowsOf(result) === 12,
  },
  'undo of text typed in end rows someone deleted': {
    isSized: true,
    people: [
      person([edit(1000, deleteRows(13, 15))], { delay: 5 }),
      person([type(900, 14, 0, 'mine'), did(1001, 'undo'), did(1600, 'redo')], { delay: 60 }),
    ],
    check: (result) => rowsOf(result) === 13 && !Object.values(result.texts).includes('mine'),
  },
  'more rows added while someone deletes end rows': {
    isSized: true,
    people: [person([edit(1000, addRows(5))]), person([edit(1001, deleteRows(14, 15))])],
    check: (result) => rowsOf(result) === 19,
  },
  'two people add more rows at the same moment': {
    isSized: true,
    people: [person([edit(1000, addRows(5))]), person([edit(1001, addRows(3))])],
    check: (result) => rowsOf(result) === 24,
  },
  'undo of more rows added just after someone deleted end rows': {
    isSized: true,
    people: [
      person([edit(1000, deleteRows(14, 15))]),
      person([edit(1001, addRows(5)), did(2000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 14,
  },
  'undo of a delete after someone added more rows': {
    isSized: true,
    people: [
      person([edit(1000, deleteRows(13, 15)), did(2000, 'undo')]),
      person([edit(1500, addRows(4))]),
    ],
    check: (result) => rowsOf(result) === 20,
  },
  'three people: end rows deleted, rows inserted there, text typed and undone': {
    isSized: true,
    people: [
      person([edit(1000, deleteRows(10, 15))], { delay: 60 }),
      person([edit(1001, insertAt('0.15', 2))], { delay: 5 }),
      person([type(1002, 12, 1, 'gone'), did(1500, 'undo')], { delay: 30 }),
    ],
    check: (result) => rowsOf(result) === 12 && !Object.values(result.texts).includes('gone'),
  },
  'two people delete every row between them': {
    isSized: true,
    people: [person([edit(1000, deleteRows(0, 7))]), person([edit(1001, deleteRows(8, 31))])],
    check: (result) =>
      rowsOf(result) === 8 && [0, 1].some((who) => isTold(result, who, 'last-line')),
  },
  'undo of more rows added while someone deleted some of them': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(3000, 'undo')]),
      person([edit(2000, deleteRows(16, 18))]),
    ],
    check: (result) => rowsOf(result) === 16,
  },
  'redo of more rows added while someone deleted some of them': {
    isSized: true,
    people: [
      person([edit(1000, addRows(4)), did(3000, 'undo'), did(4000, 'redo')]),
      person([edit(2000, deleteRows(18, 19))]),
    ],
    check: (result) => rowsOf(result) === 18,
  },
  'undo of more rows added after someone typed in one of them': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(3000, 'undo')]),
      person([type(2000, 18, 0, 'mine')]),
    ],
    check: (result) => rowsOf(result) === 19 && result.texts['Main!A19'] === 'mine',
  },
  'undo of more rows added after someone deleted old rows': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(3000, 'undo')]),
      person([edit(2000, deleteRows(2, 4))]),
    ],
    check: (result) => rowsOf(result) === 13,
  },
  'two people add more rows, one undoes': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(3000, 'undo')]),
      person([edit(2000, addRows(10))]),
    ],
    check: (result) => rowsOf(result) === 26,
  },
  'two people add more rows, then both undo': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(3000, 'undo')]),
      person([edit(2000, addRows(10)), did(4000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 16,
  },
  'two people add more rows, then both undo, the later add first': {
    isSized: true,
    people: [
      person([edit(1000, addRows(5)), did(4000, 'undo')]),
      person([edit(2000, addRows(10)), did(3000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 16,
  },
  'undo out of order: more rows added after a delete across the end, both undone': {
    isSized: true,
    rows: 1000,
    people: [
      person([edit(1000, deleteRows(990, 999)), did(3000, 'undo')]),
      person([edit(2000, addRows(100)), did(4000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 1000,
  },
  'undo out of order: a delete in rows a colleague added, after the colleague took them back': {
    isSized: true,
    rows: 1000,
    people: [
      person([edit(2000, deleteRows(1050, 1059)), did(4000, 'undo')]),
      person([edit(1000, addRows(100)), did(3000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 1000,
  },
  'undo of a delete across the end of the sheet': {
    isSized: true,
    rows: 1000,
    people: [person([edit(1000, deleteRows(990, 1010)), did(2000, 'undo')]), person([])],
    check: (result) => rowsOf(result) === 1000,
  },
  'two deletes that cover every row, both undone': {
    isSized: true,
    rows: 1000,
    people: [
      person([edit(1000, deleteRows(0, 599)), did(4000, 'undo')]),
      person([edit(2000, deleteRows(0, 449)), did(3000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 1000,
  },
  'two deletes that cover every row, undone in the order they were made': {
    isSized: true,
    rows: 1000,
    people: [
      person([edit(1000, deleteRows(0, 599)), did(3000, 'undo')]),
      person([edit(2000, deleteRows(0, 449)), did(4000, 'undo')]),
    ],
    check: (result) => rowsOf(result) === 1000,
  },
  'two add more rows, one deletes and brings back their own, then both undo the adds':
    sizeAfterEachStep(
      [
        person([
          edit(2000, addRows(4)),
          edit(3000, deleteRows(24, 27)),
          did(5000, 'undo'),
          did(6000, 'undo'),
        ]),
        person([edit(1000, addRows(8)), did(4000, 'undo')]),
      ],
      [24, 28, 24, 16, 16, 16],
    ),
  'two add more rows, one undoes, then someone deletes added rows outside the end':
    sizeAfterEachStep(
      [
        person([edit(2000, addRows(4)), did(5000, 'undo')]),
        person([edit(1000, addRows(8)), did(3000, 'undo')]),
        person([edit(4000, deleteRows(24, 26))]),
      ],
      [24, 28, 20, 20, 16],
    ),
  'a delete across old and added rows, the add undone before the delete': sizeAfterEachStep(
    [
      person([edit(1000, addRows(4)), did(3000, 'undo')]),
      person([edit(2000, deleteRows(14, 17)), did(4000, 'undo')]),
    ],
    [20, 16, 14, 16],
  ),
  'a delete across old and added rows, the delete undone before the add': sizeAfterEachStep(
    [
      person([edit(1000, addRows(4)), did(4000, 'undo')]),
      person([edit(2000, deleteRows(14, 17)), did(3000, 'undo')]),
    ],
    [20, 16, 20, 16],
  ),
  'more rows added after two deletes emptied the sheet, then everything undone': sizeAfterEachStep(
    [
      person([edit(1000, deleteRows(0, 599)), did(6000, 'undo')]),
      person([edit(2000, deleteRows(0, 399)), did(4000, 'undo')]),
      person([edit(3000, addRows(100)), did(5000, 'undo')]),
    ],
    [400, 1, 101, 501, 400, 1000],
    1000,
  ),
  'a redo of more rows after a colleague added some of the same rows, then both undone':
    sizeAfterEachStep(
      [
        person([edit(1000, addRows(5)), did(2000, 'undo'), did(4000, 'redo'), did(5000, 'undo')]),
        person([edit(3000, addRows(2)), did(6000, 'undo')]),
      ],
      [21, 16, 18, 23, 18, 16],
    ),
  'an undo of more rows that data a colleague typed keeps in the sheet stays for redo':
    sizeAfterEachStep(
      [
        person([edit(1000, addRows(5)), did(3000, 'undo'), did(4000, 'redo'), did(6000, 'undo')]),
        person([type(2000, 20, 0, 'mine'), type(5000, 20, 0, '')]),
      ],
      [21, 21, 21, 21, 21, 16],
    ),
  'more rows added, undone and redone on an emptied sheet, then a later add undone':
    aroundEmptySheet('row', 16, [1, 6, 1, 6, 1, 16, 19, 16]),
  'more columns added, undone and redone on an emptied sheet, then a later add undone':
    aroundEmptySheet('col', 9, [1, 6, 1, 6, 1, 9, 12, 9]),
  'more rows added on an emptied sheet, undone, redone after the rows came back, undone again':
    redoAfterSheetCameBack('row', 16, [1, 6, 1, 16, 21, 16]),
  'more columns added on an emptied sheet, undone, redone after the columns came back, undone again':
    redoAfterSheetCameBack('col', 9, [1, 6, 1, 9, 14, 9]),
  'more rows redone across someone emptying the sheet and bringing the rows back':
    redoAcrossEmptying('row', 16, [21, 16, 1, 6, 1, 16, 21, 16]),
  'more columns redone across someone emptying the sheet and bringing the columns back':
    redoAcrossEmptying('col', 9, [14, 9, 1, 6, 1, 9, 14, 9]),
} satisfies Record<string, Case>

function trim(world: World): void {
  world.copyNow()
  world.server.trim(world.server.head)
}

export const cases: [string, Case][] = Object.entries(CASES)

export async function runCase(found: Case): Promise<Result & { isRight: boolean }> {
  const rows = found.isBig ? 500_000 : found.rows
  const mix = found.isSized ? SIZED : HARSH
  const script: Script = {
    seed: 5,
    mix,
    people: found.people,
    start: startCopy(5, mix, rows),
    newTab: found.isBig ? { row: 500_000, col: 8192 } : { row: 12, col: 6 },
    hasFaults: !!found.hasFaults,
    maxChars: found.maxChars,
  }
  const result = await new World(script, found.extras).run()
  return { ...result, isRight: !result.failures.length && !!found.check(result) }
}
