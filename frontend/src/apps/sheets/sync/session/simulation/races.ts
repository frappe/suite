import type { Run } from '../../ids'
import type { Tab } from '../../lists'
import type { Box } from '../../objects'
import type { Json } from '../../steps'
import type { Session } from '../session'
import type { Edit } from '../types'
import { all, did, edit, insertAt, insertTyped, isTold, person, type, type Case } from './cases'
import type { Result } from './world'

const merge =
  (id: string, range: [string, string, string, string]) =>
  (_: Session, tab: Tab): Edit => ({
    op: 'put',
    sheet: tab.id,
    type: 'merge',
    id,
    value: { range },
  })

const format =
  (rows: [number, number] | null, cols: [number, number] | null, set: Record<string, Json>) =>
  (_: Session, tab: Tab): Edit => {
    const range: [Run[] | null, Run[] | null] = [
      rows && tab.rows.between(...rows),
      cols && tab.cols.between(...cols),
    ]
    return { op: 'format', sheet: tab.id, ranges: [range], set }
  }

const numberFormat =
  (numFmt: string) =>
  (session: Session, tab: Tab): Edit => {
    const [row, col] = [tab.rows.at(0) ?? '', tab.cols.at(6) ?? '']
    const text = session.workbook.cellText(tab.id, row, col) ?? ''
    return { op: 'set', sheet: tab.id, cells: [{ row, col, text, numFmt }] }
  }

const lastTab = (session: Session) => session.workbook.lists.live().at(-1)?.id ?? ''

const moveTab =
  (sheet: string, before: (session: Session) => string) =>
  (session: Session): Edit => ({ op: 'tab', do: 'move', sheet, before: before(session) })

const deleteTab =
  (sheet: (session: Session) => string) =>
  (session: Session): Edit => ({ op: 'tab', do: 'delete', sheet: sheet(session) })

const addTabBefore =
  (before: string) =>
  (session: Session): Edit => {
    const [browser, first] = session.newIds(1) ?? [0, 0]
    return { op: 'tab', do: 'add', sheet: `${browser}.${first}`, name: 'Sheet3', before }
  }

const lines = ({ world }: Result, tab: string, axis: 'rows' | 'cols') =>
  world.server.lists.tab(tab)?.[axis].length ?? 0

const meets = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]
const isApart = (boxes: readonly Box[]) =>
  boxes.every((a, i) => boxes.every((b, j) => i === j || !meets(a, b)))

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const column = ({ texts }: Result, col: string) =>
  Array.from({ length: 12 }, (_, i) => texts[`Main!${col}${i + 1}`] ?? '')

export const RACES = {
  'values: three people type into one cell at the same moment': {
    people: [
      person([type(1000, 0, 6, 'first')], { delay: 5 }),
      person([type(1000, 0, 6, 'second')], { delay: 40 }),
      person([type(1000, 0, 6, 'third')], { delay: 80 }),
    ],
    check: ({ texts }) => ['first', 'second', 'third'].includes(texts['Main!G1'] ?? ''),
  },
  'formats: bold and not bold on one cell at the same moment': {
    people: [
      person([edit(1000, format([0, 0], [0, 0], { bold: false }))], { delay: 5 }),
      person([edit(1000, format([0, 0], [0, 0], { bold: true }))], { delay: 60 }),
    ],
    check: ({ styles }) => styles['Main!A1']?.bold === true,
  },
  'formats: a whole-row format while someone inserts a row inside it': {
    people: [
      person([edit(1000, format([1, 2], null, { bold: true }))], { delay: 60 }),
      person([edit(1000, insertAt('0.3'))], { delay: 5 }),
    ],
    check: ({ styles }) => styles['Main!A2']?.bold === true && styles['Main!A4']?.bold === true,
  },
  'formats: undo of a fill after a colleague filled the same cell again': {
    people: [
      person([edit(1000, format([0, 0], [6, 6], { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.backgroundColor === '#00f' || isTold(result, 0, 'cant-undo'),
  },
  'formats: undo pressed offline before a later fill by a colleague arrives': {
    people: [
      person([edit(1000, format([0, 0], [6, 6], { backgroundColor: '#f00' })), did(3500, 'undo')], {
        offline: [[2500, 5000]],
      }),
      person([edit(3000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.backgroundColor === '#00f' && isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a fill sent just before a colleague fills the same cell, which lands first': {
    people: [
      person([edit(1000, format([0, 0], [6, 6], { backgroundColor: '#f00' })), did(3000, 'undo')], {
        delay: 200,
      }),
      person([edit(2990, format([0, 0], [6, 6], { backgroundColor: '#00f' }))], { delay: 5 }),
    ],
    check: ({ styles }) => styles['Main!G1']?.backgroundColor === '#00f',
  },
  'formats: undo of a whole-row fill sent just before a colleague fills one cell in it': {
    people: [
      person([edit(1000, format([0, 0], null, { backgroundColor: '#f00' })), did(3000, 'undo')], {
        delay: 200,
      }),
      person([edit(2990, format([0, 0], [6, 6], { backgroundColor: '#00f' }))], { delay: 5 }),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === '#00f' &&
      styles['Main!A1']?.backgroundColor === undefined,
  },
  'formats: undo of a whole-row fill pressed offline before a colleague fills one cell in it': {
    people: [
      person([edit(1000, format([0, 0], null, { backgroundColor: '#f00' })), did(3500, 'undo')], {
        offline: [[2500, 5000]],
      }),
      person([edit(3000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === '#00f' &&
      styles['Main!A1']?.backgroundColor === undefined,
  },
  'formats: undo of a whole-column fill pressed offline before a colleague fills one cell in it': {
    people: [
      person([edit(1000, format(null, [6, 6], { backgroundColor: '#f00' })), did(3500, 'undo')], {
        offline: [[2500, 5000]],
      }),
      person([edit(3000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === '#00f' &&
      styles['Main!G2']?.backgroundColor === undefined,
  },
  'formats: undo of a number format pressed offline before a colleague changes it': {
    people: [
      person([edit(1000, numberFormat('0.00%')), did(3500, 'undo')], { offline: [[2500, 5000]] }),
      person([type(500, 0, 6, '5'), edit(3000, numberFormat('#,##0.00'))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.num_fmt === '#,##0.00' && isTold(result, 0, 'cant-undo'),
  },
  'undo: typed value undone offline while a colleague types over it gives one notice': {
    people: [
      person([type(1000, 0, 6, '5'), did(3500, 'undo')], { offline: [[2500, 5000]] }),
      person([type(3000, 0, 6, '7')]),
    ],
    check: (result) =>
      result.texts['Main!G1'] === '7' &&
      result.notices.filter(({ who, kind }) => who === 0 && kind === 'cant-undo').length === 1,
  },
  'formats: undo of bold after a colleague turned bold off on the same cell': {
    people: [
      person([edit(1000, format([0, 0], [6, 6], { bold: true })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], [6, 6], { bold: false }))]),
    ],
    check: (result) => result.styles['Main!G1']?.bold === false || isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a border after a colleague changed the same border': {
    people: [
      person([
        edit(1000, format([0, 0], [6, 6], { borderTop: { style: 'thin', color: '#f00' } })),
        did(3000, 'undo'),
      ]),
      person([
        edit(2000, format([0, 0], [6, 6], { borderTop: { style: 'thick', color: '#00f' } })),
      ]),
    ],
    check: (result) =>
      same(result.styles['Main!G1']?.borderTop, { style: 'thick', color: '#00f' }) ||
      isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a number format after a colleague changed it': {
    people: [
      person([edit(1000, numberFormat('0.00%')), did(3000, 'undo')]),
      person([type(500, 0, 6, '5'), edit(2000, numberFormat('#,##0.00'))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.num_fmt === '#,##0.00' || isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a number format nobody else touched': {
    people: [
      person([edit(1000, numberFormat('0.00%')), did(3000, 'undo')]),
      person([type(500, 0, 6, '5')]),
    ],
    check: ({ styles, texts }) =>
      styles['Main!G1']?.num_fmt === undefined && texts['Main!G1'] === '5',
  },
  'formats: undo of a whole-row fill after a colleague filled the row again': {
    people: [
      person([edit(1000, format([0, 0], null, { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], null, { backgroundColor: '#00f' }))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.backgroundColor === '#00f' || isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a whole-column fill after a colleague filled the column again': {
    people: [
      person([edit(1000, format(null, [6, 6], { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format(null, [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: (result) =>
      result.styles['Main!G1']?.backgroundColor === '#00f' || isTold(result, 0, 'cant-undo'),
  },
  'formats: undo of a fill on two cells after a colleague filled one of them': {
    people: [
      person([edit(1000, format([0, 1], [6, 6], { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === '#00f' &&
      styles['Main!G2']?.backgroundColor === undefined,
  },
  'formats: undo of a whole-row fill after a colleague filled one cell in it': {
    people: [
      person([edit(1000, format([0, 0], null, { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], [6, 6], { backgroundColor: '#00f' }))]),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === '#00f' &&
      styles['Main!A1']?.backgroundColor === undefined,
  },
  'formats: undo of a fill nobody else touched': {
    people: [
      person([edit(1000, format([0, 1], [6, 6], { backgroundColor: '#f00' })), did(3000, 'undo')]),
      person([edit(2000, format([0, 0], [2, 2], { backgroundColor: '#00f' }))]),
    ],
    check: ({ styles }) =>
      styles['Main!G1']?.backgroundColor === undefined &&
      styles['Main!G2']?.backgroundColor === undefined &&
      styles['Main!C1']?.backgroundColor === '#00f',
  },
  'formats: a fill on a row that a sort moves at the same moment': {
    people: [
      person([type(500, 0, 0, '99'), did(1000, 'sort', all)], { delay: 5 }),
      person([edit(1000, format([0, 0], [2, 2], { backgroundColor: '#0f0' }))], { delay: 60 }),
    ],
    check: ({ styles }) => styles['Main!C12']?.backgroundColor === '#0f0',
  },
  'rows: two people delete overlapping rows at the same moment': {
    people: [
      person([did(1000, 'delete', { row: 2, count: 2 })], { delay: 5 }),
      person([did(1000, 'delete', { row: 3, count: 2 })], { delay: 60 }),
    ],
    check: (result) => lines(result, '0.1', 'rows') === 13,
  },
  'rows: three people delete overlapping rows at the same moment': {
    people: [
      person([did(1000, 'delete', { row: 2, count: 2 })], { delay: 5 }),
      person([did(1000, 'delete', { row: 3, count: 2 })], { delay: 40 }),
      person([did(1000, 'delete', { row: 4, count: 2 })], { delay: 80 }),
    ],
    check: (result) => lines(result, '0.1', 'rows') === 12,
  },
  'rows: a row with text goes in before a row someone deletes': {
    people: [
      person([edit(1000, insertTyped('0.4', 'kept'))], { delay: 60 }),
      person([did(1000, 'delete', { row: 3, count: 1 })], { delay: 5 }),
    ],
    check: ({ texts }) => texts['Main!A4'] === 'kept',
  },
  'rows: a formula typed against a row someone deletes at the same moment': {
    people: [
      person([did(1000, 'delete', { row: 3, count: 1 })], { delay: 5 }),
      person([type(1000, 0, 6, '=A4*2')], { delay: 60 }),
    ],
    check: ({ texts }) => texts['Main!G1'] === '=#REF!*2',
  },
  'cols: a column deleted while someone types into it': {
    people: [
      person([did(1000, 'deleteCol', { col: 2 })], { delay: 5 }),
      person([type(1000, 0, 2, 'lost?')], { delay: 60 }),
    ],
    check: (result) =>
      !Object.values(result.texts).includes('lost?') &&
      (isTold(result, 1, 'gone') || isTold(result, 1, 'deleted')),
  },
  'cols: two people insert a column before the same column': {
    people: [
      person([did(1000, 'insertCol', { col: 1 })], { delay: 5 }),
      person([did(1000, 'insertCol', { col: 1 })], { delay: 60 }),
    ],
    check: (result) => lines(result, '0.1', 'cols') === 11 && result.texts['Main!F1'] === '=A1+D1',
  },
  'sort: two people sort one range by different columns at the same moment': {
    people: [
      person([did(1000, 'sort', { ...all, key: 0 })], { delay: 5 }),
      person([did(1000, 'sort', { ...all, key: 1, direction: 'desc' })], { delay: 60 }),
    ],
    check: (result) =>
      same(column(result, 'B'), [
        '60',
        '54',
        '52',
        '46',
        '45',
        '44',
        '40',
        '39',
        '30',
        '17',
        '7',
        '6',
      ]),
  },
  'sort: three people sort one range at the same moment': {
    people: [
      person([did(1000, 'sort', { ...all, key: 0 })], { delay: 5 }),
      person([did(1000, 'sort', { ...all, key: 1, direction: 'desc' })], { delay: 40 }),
      person([did(1000, 'sort', { ...all, key: 2 })], { delay: 80 }),
    ],
    check: (result) =>
      same(column(result, 'C'), [
        'Ångström',
        'Ångström',
        'Åre',
        'Öberg',
        'Vik',
        'Vik',
        'Vik',
        'Zimmer',
        'Zimmer',
        'Zorn',
        'Zorn',
        'Zorn',
      ]),
  },
  'sort: a row with text goes in inside a range being sorted': {
    people: [
      person([did(1000, 'sort', all)], { delay: 5 }),
      person([edit(1000, insertTyped('0.5', 'new row'))], { delay: 60 }),
    ],
    check: ({ texts }) => Object.values(texts).includes('new row'),
  },
  'sort: a row moved inside a range being sorted': {
    people: [
      person([did(1000, 'sort', all)], { delay: 5 }),
      person([did(1000, 'move', { row: 2, count: 1 })], { delay: 60 }),
    ],
    check: (result) => lines(result, '0.1', 'rows') === 16,
  },
  'sort: undo of a sort after someone typed in a sorted row': {
    people: [
      person([type(500, 0, 0, '99'), did(1000, 'sort', all), did(3000, 'undo')]),
      person([type(2000, 11, 2, 'edited')]),
    ],
    check: (result) => result.texts['Main!C1'] === 'edited' || isTold(result, 0, 'cant-undo'),
  },
  'sort: redo of a sort after someone typed in its range': {
    people: [
      person([type(500, 0, 0, '99'), did(1000, 'sort', all), did(2000, 'undo'), did(4000, 'redo')]),
      person([type(3000, 5, 2, 'mine')]),
    ],
    check: ({ texts }) => Object.values(texts).includes('mine'),
  },
  'merges: a merge while someone inserts a row inside it': {
    people: [
      person([edit(1000, merge('2.9', ['0.3', '0.1', '0.4', '0.2']))], { delay: 60 }),
      person([edit(1000, insertAt('0.4'))], { delay: 5 }),
    ],
    check: ({ merges }) => same(merges['Main'], [[2, 0, 4, 1]]),
  },
  'merges: the top row of a merge deleted at the same moment': {
    people: [
      person([edit(1000, merge('2.9', ['0.3', '0.1', '0.5', '0.2']))], { delay: 60 }),
      person([did(1000, 'delete', { row: 2, count: 1 })], { delay: 5 }),
    ],
    check: ({ merges }) => same(merges['Main'], [[2, 0, 3, 1]]),
  },
  'merges: every row of a merge deleted at the same moment': {
    people: [
      person([edit(1000, merge('2.9', ['0.3', '0.1', '0.4', '0.2']))], { delay: 60 }),
      person([did(1000, 'delete', { row: 2, count: 2 })], { delay: 5 }),
    ],
    check: ({ merges }) => !merges['Main']?.length,
  },
  'merges: two people merge overlapping cells at the same moment': {
    people: [
      person([edit(1000, merge('1.9', ['0.3', '0.1', '0.4', '0.2']))], { delay: 5 }),
      person([edit(1000, merge('2.9', ['0.4', '0.2', '0.5', '0.3']))], { delay: 60 }),
    ],
    check: ({ merges }) => same(merges['Main'], [[2, 0, 3, 1]]),
  },
  'merges: three people merge overlapping cells at the same moment': {
    people: [
      person([edit(1000, merge('1.9', ['0.3', '0.1', '0.4', '0.2']))], { delay: 5 }),
      person([edit(1000, merge('2.9', ['0.4', '0.2', '0.5', '0.3']))], { delay: 40 }),
      person([edit(1000, merge('3.9', ['0.2', '0.1', '0.3', '0.1']))], { delay: 80 }),
    ],
    check: ({ merges }) => same(merges['Main'], [[2, 0, 3, 1]]),
  },
  'merges: a column under a merge deleted, then undone': {
    people: [
      person([edit(500, merge('1.9', ['0.3', '0.1', '0.4', '0.3']))]),
      person([did(1000, 'deleteCol', { col: 1 }), did(2000, 'undo')]),
    ],
    check: ({ merges }) => same(merges['Main'], [[2, 0, 3, 2]]),
  },
  'merges: a row moved out of one merge past another': {
    people: [
      person([
        edit(500, merge('1.8', ['0.3', '0.1', '0.4', '0.2'])),
        edit(700, merge('1.9', ['0.6', '0.1', '0.7', '0.2'])),
      ]),
      person([
        edit(1500, (_, tab) => ({
          op: 'move',
          sheet: tab.id,
          axis: 'row',
          ids: tab.rows.between(2, 2),
          before: '0.8',
        })),
      ]),
    ],
    check: ({ merges }) => isApart(merges['Main'] ?? []),
  },
  'merges: a row moved out of a merge while someone merges below it': {
    people: [
      person([edit(500, merge('1.8', ['0.3', '0.1', '0.4', '0.2']))]),
      person(
        [
          edit(1500, (_, tab) => ({
            op: 'move',
            sheet: tab.id,
            axis: 'row',
            ids: tab.rows.between(2, 2),
            before: '0.8',
          })),
        ],
        { delay: 5 },
      ),
      person([edit(1500, merge('3.9', ['0.6', '0.1', '0.7', '0.2']))], { delay: 60 }),
    ],
    check: ({ merges }) => isApart(merges['Main'] ?? []),
  },
  'tabs: a tab deleted while someone types on it': {
    people: [
      person([did(1000, 'deleteTab', { tab: '0.2' })], { delay: 5 }),
      person([type(1000, 0, 3, 'lost?', '0.2')], { delay: 60 }),
    ],
    check: (result) =>
      result.tabs.length === 1 && (isTold(result, 1, 'gone') || isTold(result, 1, 'deleted')),
  },
  'tabs: a tab deleted while someone sorts it': {
    people: [
      person([did(1000, 'deleteTab', { tab: '0.2' })], { delay: 5 }),
      person([did(1000, 'sort', { ...all, tab: '0.2', through: 5, right: 2 })], { delay: 60 }),
    ],
    check: ({ tabs }) => same(tabs, ['Main']),
  },
  'tabs: undo of a tab delete after someone typed elsewhere': {
    people: [
      person([did(1000, 'deleteTab', { tab: '0.2' }), did(3000, 'undo')]),
      person([type(2000, 0, 6, '=SUM(A1:A3)')]),
    ],
    check: ({ tabs, texts }) => same(tabs, ['Main', 'Data']) && texts['Data!C6'] === '=SUM(A1:A5)',
  },
  'tabs: two people rename two tabs to one name at the same moment': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.1', text: 'Costs' })], { delay: 5 }),
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Costs' })], { delay: 60 }),
    ],
    check: (result) => same(result.tabs, ['Costs', 'Data']) && isTold(result, 1, 'name-taken'),
  },
  'tabs: three people rename one tab at the same moment': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Costs' })], { delay: 5 }),
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Q1' })], { delay: 40 }),
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Budget 2' })], { delay: 80 }),
    ],
    check: (result) =>
      same(result.tabs, ['Main', 'Costs']) &&
      isTold(result, 1, 'renamed') &&
      isTold(result, 2, 'renamed'),
  },
  'tabs: a rename and a new tab take one name at the same moment': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Sheet3' })], { delay: 5 }),
      person([did(1000, 'addTab')], { delay: 60 }),
    ],
    check: ({ tabs }) => tabs.length === 3 && new Set(tabs.map((t) => t.toLowerCase())).size === 3,
  },
  'tabs: a formula typed with the old name of a tab renamed at the same moment': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Costs' })], { delay: 5 }),
      person([type(1000, 0, 6, '=Data!A1*2')], { delay: 60 }),
    ],
    check: ({ texts }) => texts['Main!G1'] === '=Costs!A1*2',
  },
  'tabs: a tab moved while someone deletes the tab it was put before': {
    people: [
      person([did(500, 'addTab'), did(1000, 'moveTab', { tab: '0.2' })], { delay: 60 }),
      person([did(1000, 'deleteTab', { tab: '0.1' })], { delay: 5 }),
    ],
    check: ({ tabs }) => same(tabs, ['Data', 'Sheet3']),
  },
  'tabs: a tab moved before the last tab while someone deletes that tab': {
    people: [
      person([did(500, 'addTab'), edit(1000, moveTab('0.1', lastTab))], { delay: 60 }),
      person([edit(1000, deleteTab(lastTab))], { delay: 5 }),
    ],
    check: ({ tabs }) => same(tabs, ['Data', 'Main']),
  },
  'tabs: a tab added before a tab someone deletes at the same moment': {
    people: [
      person([edit(1000, addTabBefore('0.1'))], { delay: 60 }),
      person([did(1000, 'deleteTab', { tab: '0.1' })], { delay: 5 }),
    ],
    check: ({ tabs }) => same(tabs, ['Data', 'Sheet3']),
  },
  'tabs: a tab added while someone reorders': {
    people: [
      person([did(1000, 'addTab')], { delay: 5 }),
      person([did(1000, 'moveTab', { tab: '0.2' })], { delay: 60 }),
    ],
    check: ({ tabs }) => same(tabs, ['Data', 'Main', 'Sheet3']),
  },
  'tabs: undo of a tab move after someone added a tab': {
    people: [
      person([did(1000, 'moveTab', { tab: '0.2' }), did(3000, 'undo')]),
      person([did(2000, 'addTab')]),
    ],
    check: ({ tabs }) => tabs[0] === 'Main' && tabs.length === 3,
  },
  'tabs: undo of a rename after a colleague renamed the tab again': {
    people: [
      person([did(1000, 'renameTab', { tab: '0.2', text: 'Costs' }), did(3000, 'undo')]),
      person([did(2000, 'renameTab', { tab: '0.2', text: 'Q1' })]),
    ],
    check: (result) => result.tabs.includes('Q1') || isTold(result, 0, 'cant-undo'),
  },
  'undo: redo of a typed value after a colleague changed it': {
    people: [
      person([type(1000, 0, 6, 'a'), did(1500, 'undo'), did(3000, 'redo')]),
      person([type(2000, 0, 6, 'b')]),
    ],
    check: ({ texts }) => texts['Main!G1'] === 'b',
  },
  'undo: undo of a row insert after a colleague typed in the new row': {
    people: [
      person([edit(1000, insertAt('0.3')), did(3000, 'undo')]),
      person([type(2000, 2, 6, 'mine')]),
    ],
    check: ({ texts }) => Object.values(texts).includes('mine'),
  },
  'undo: three people undo at the same moment after editing one cell in turn': {
    people: [
      person([type(1000, 0, 6, 'a'), did(4000, 'undo')], { delay: 5 }),
      person([type(2000, 0, 6, 'b'), did(4000, 'undo')], { delay: 40 }),
      person([type(3000, 0, 6, 'c'), did(4000, 'undo')], { delay: 80 }),
    ],
    check: (result) =>
      result.texts['Main!G1'] === 'b' &&
      isTold(result, 0, 'cant-undo') &&
      isTold(result, 1, 'cant-undo'),
  },
  'undo: undo of a column delete after a colleague inserted a column before it': {
    people: [
      person([did(1000, 'deleteCol', { col: 2 }), did(3000, 'undo')]),
      person([did(2000, 'insertCol', { col: 0 })]),
    ],
    check: ({ texts }) => texts['Main!E1'] === '=B1+C1',
  },
} satisfies Record<string, Case>

const entries: [string, Case][] = Object.entries(RACES)
export const races = entries.filter(([name]) => !name.startsWith('SHT-'))
export const flaws = entries.filter(([name]) => name.startsWith('SHT-'))
