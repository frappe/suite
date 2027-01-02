import { createCellProvider } from '../../core/cell-provider'
import { createWorkbookClient } from '../../core/client'
import { importedInput, toDayFirst, typedInput } from '../../core/date-order'
import { createDisplayCache } from '../../core/display-cache'
import { MAX_VIEWPORT_CELLS } from '../../core/limits'
import {
  inheritFormats,
  showsTypedFormat,
  sureLook,
  unsureAreas,
} from '../../engine/formula-format.js'
import { definedNameChanges } from '../../engine/named-ranges.js'
import { parseSparkline } from '../../engine/sparkline.js'
import {
  exactInput,
  showsPercent,
  typedAsPercent,
  withTypedFormat,
} from '../../engine/typed-formats.js'
import { readUsedCells } from '../../engine/used-cells-read'
import { numFmtFromEngine } from '../../engine/xlsx-io.js'
import { cellId, cellKey, parseCellId } from '../../utils/cells.js'
import { applyNumberFmt, steppedDecimals } from '../../utils/format-number.js'

const MAX_FORMAT_CELLS = 10000
export function useWorkbook({
  currentSheet,
  namedRanges,
  getGrid,
  sheetNames,
  syncNames,
  onVersion,
  onUsedExtent,
  onUsedCells,
  onWritten,
  onCrash,
  onCellsShown,
  numberFormatOf,
  setNumberFormat,
  isDayFirst = () => false,
}) {
  let engine = null

  /**
   * @param {Uint8Array | null} [snapshotBytes]
   * @param {import('../../core/client').WorkerPort} [port]
   */
  async function startEngine(snapshotBytes = null, port = undefined) {
    stopEngine()
    const cache = createDisplayCache()
    const echo = {
      setProvisional: (sheet, row, col, input) =>
        cache.setProvisional(sheet, row, col, isDayFirst() ? toDayFirst(input) : input),
      settleProvisional: cache.settleProvisional,
    }
    const client = await createWorkbookClient({ echo, snapshotBytes, ...(port && { port }) })
    client.onCommandError((f) =>
      console.error('[sheets] IronCalc rejected', f.command.type, f.error),
    )
    const provider = createCellProvider({
      client,
      cache,
      requestRender: () => {
        getGrid()?.scheduleRender?.()
        onCellsShown?.()
      },
      isDayFirst,
    })
    const offSheets = client.onSheets(() => {
      syncNames()
      syncDefinedNames()
    })
    const offVersion = client.onVersion(() => onVersion())
    const offCrash = client.onCrash((reason) => onCrash(reason))
    engine = { client, provider, offSheets, offVersion, offCrash }
    namesInEngine = new Map()
    syncNames()
    syncDefinedNames()
    refreshUsedCells()
    getGrid()?.render?.()
  }

  function stopEngine() {
    engine?.offSheets()
    engine?.offVersion()
    engine?.offCrash()
    engine?.provider.dispose()
    engine?.client.terminate()
    engine = null
  }

  function engineClient() {
    return engine?.client ?? null
  }

  function engineBytes() {
    if (!engine) return Promise.reject(new Error('IronCalc is not running'))
    return engine.client.toBytes()
  }

  let route = null
  let typedInputs = null
  function setRoute(next, readTypedInputs) {
    route = next
    typedInputs = readTypedInputs
  }
  function dispatch(typed, toEngine = typedInput) {
    const order = isDayFirst() ? 'dmy' : 'mdy'
    const cmd = withEngineDates(typed, (text) => toEngine(text, order))
    if (route) route(cmd)
    else engine?.client.dispatch(cmd)
  }

  function withEngineDates(cmd, toEngine) {
    const { type, payload } = cmd
    if (type === 'batch') {
      const commands = payload.commands.map((c) => withEngineDates(c, toEngine))
      return { ...cmd, payload: { ...payload, commands } }
    }
    if (type !== 'setInput') return cmd
    return { ...cmd, payload: { ...payload, input: toEngine(payload.input) } }
  }

  let commandSeq = 0

  function command(type, payload) {
    return { id: `ui-${Date.now()}-${commandSeq++}`, actor: 'local', ts: Date.now(), type, payload }
  }

  function inputCommand(sn, id, value) {
    const p = parseCellId(id)
    if (!p) return null
    const row = p.row + 1
    const col = p.col + 1
    const input = value == null ? '' : String(value)
    return input === ''
      ? command('clearContents', { sheet: sn, range: { r1: row, c1: col, r2: row, c2: col } })
      : command('setInput', { sheet: sn, row, col, input })
  }

  function writeInputs(sn, map, { imported = false } = {}) {
    if (!engine) return
    const commands = Object.entries(map)
      .map(([id, value]) => inputCommand(sn, id, value))
      .filter(Boolean)
    const toEngine = imported ? importedInput : typedInput
    if (commands.length === 1) dispatch(commands[0], toEngine)
    else if (commands.length > 1) dispatch(command('batch', { commands }), toEngine)
    if (commands.length) onWritten?.(sn, Object.keys(map))
  }

  let typing = null

  function typeInputs(sn, map, isTypedOver = false) {
    if (typing) return queueTyping(() => typeNow(sn, map, isTypedOver))
    const later = typeNow(sn, map, isTypedOver)
    return later && queueTyping(() => later)
  }

  function queueTyping(run) {
    const next = (typing ?? Promise.resolve()).catch(() => {}).then(run)
    typing = next
    const settle = () => {
      if (typing === next) typing = null
    }
    next.then(settle, settle)
    return next
  }

  function typeNow(sn, map, isTypedOver) {
    const writes = {}
    for (const [id, value] of Object.entries(map)) {
      const before = inputAt(id, sn) ?? paintedInput(id, sn) ?? ''
      if (value === before && !isTypedOver && !value.startsWith('=')) continue
      const shown = displayValue(id, sn)
      const isPercent =
        (isTypedOver || !(Math.abs(Number(before)) >= 1)) &&
        !before.startsWith("'") &&
        showsPercent(shown, numberFormatOf?.(id, sn))
      writes[id] = retype(isPercent ? typedAsPercent(value) : value, before, shown)
    }
    if (!setNumberFormat || !numberFormatOf) return writeInputs(sn, writes)
    const look = { numberFormatOf, hasTypedFormat, sheetNamed }
    if (!unsureAreas(writes, sn, look).length) return finishTyping(sn, writes, look)
    return sureLook(writes, sn, look, readTypedCells).then((sure) => finishTyping(sn, writes, sure))
  }

  function finishTyping(sn, writes, look) {
    writeInputs(sn, writes)
    inheritFormats(writes, sn, { ...look, setNumberFormat })
  }

  async function readTypedCells(areas) {
    const typed = new Set()
    for (const { sheet, ...rect } of areas) {
      const { displays, numbers } = await readRect(sheet, rect, { numbers: true })
      displays.forEach((row, i) =>
        row.forEach((shown, j) => {
          const id = cellId(rect.r0 + i, rect.c0 + j)
          if (showsTypedFormat(numbers.has(id), shown)) typed.add(`${sheet}!${id}`)
        }),
      )
    }
    return typed
  }

  function hasTypedFormat(id, sn = currentSheet.value) {
    const isNumber = isNumberAt(id, sn)
    return isNumber === undefined ? undefined : showsTypedFormat(isNumber, displayValue(id, sn))
  }

  function sheetNamed(name) {
    const lower = name.toLowerCase()
    return sheetNames().find((sheet) => sheet.toLowerCase() === lower) ?? null
  }

  async function overwriteInputs(sn, map) {
    if (!engine) return
    const cells = []
    for (const id of Object.keys(map)) {
      const p = parseCellId(id)
      if (p) cells.push({ row: p.row + 1, col: p.col + 1 })
    }
    const res = await readCells({ sheet: sn, cells, what: ['input', 'display'] })
    const writes = {}
    for (const { row, col, input, display } of res.cells) {
      const id = cellId(row - 1, col - 1)
      writes[id] = retype(map[id], input, display)
    }
    writeInputs(sn, writes)
  }

  function retype(value, before, shown) {
    return before.startsWith("'") ? value : withTypedFormat(value, shown)
  }

  let namesInEngine = new Map()
  function syncDefinedNames() {
    if (!engine) return
    const { sent, changes } = definedNameChanges(namesInEngine, namedRanges().list(), sheetNames())
    const commands = changes.map((c) => command(c.type, c.payload))
    namesInEngine = sent
    if (commands.length === 1) engine.client.dispatch(commands[0])
    else if (commands.length > 1) engine.client.dispatch(command('batch', { commands }))
  }

  function resyncDefinedNames() {
    namesInEngine = new Map([...namesInEngine.keys()].map((name) => [name, null]))
    syncDefinedNames()
  }

  function inputAt(id, sn = currentSheet.value) {
    const p = parseCellId(id)
    return p && engine ? engine.provider.getInput(sn, p.row + 1, p.col + 1) : undefined
  }

  function paintedInput(id, sn = currentSheet.value) {
    const p = parseCellId(id)
    return p && engine ? engine.provider.peekInput(sn, p.row + 1, p.col + 1) : undefined
  }

  async function readCells(args) {
    return engine ? engine.client.readCells({ ...args, dayFirst: isDayFirst() }) : { cells: [] }
  }

  async function findCells(sheet, query, { all = false } = {}) {
    if (!engine) return []
    const { cells } = await engine.client.findCells({ sheet, query, all, dayFirst: isDayFirst() })
    return cells
  }

  function refreshShown() {
    engine?.provider.refresh()
  }

  async function readRect(
    sn,
    rect,
    { numFmts: wantFmts = false, numbers: wantNumbers = false } = {},
  ) {
    const inputs = []
    const displays = []
    const numFmts = []
    const numbers = new Set()
    const result = () => ({
      inputs,
      displays,
      ...(wantFmts && { numFmts }),
      ...(wantNumbers && { numbers }),
    })
    if (!engine) return result()
    const cols = rect.c1 - rect.c0 + 1
    const step = Math.max(1, Math.floor(MAX_VIEWPORT_CELLS / cols))
    for (let r = rect.r0; r <= rect.r1; r += step) {
      const res = await engine.client.readViewport({
        sheet: sn,
        r1: r + 1,
        c1: rect.c0 + 1,
        r2: Math.min(r + step - 1, rect.r1) + 1,
        c2: rect.c1 + 1,
        includeInputs: true,
        includeNumFmts: wantFmts,
        includeNumbers: wantNumbers,
        dayFirst: isDayFirst(),
      })
      inputs.push(...(res.inputs ?? []))
      displays.push(...res.values)
      if (wantFmts) numFmts.push(...(res.numFmts ?? []))
      const found = res.numbers ?? []
      for (let i = 0; i < found.length; i += 2)
        numbers.add(cellId(r + found[i], rect.c0 + found[i + 1]))
    }
    const typedAt = typedInputs?.(sn)
    inputs.forEach((row, i) =>
      row.forEach((input, j) => {
        if (parseSparkline(input)) displays[i][j] = ''
        if (typedAt && input) row[j] = exactInput(input, typedAt(rect.r0 + i, rect.c0 + j))
      }),
    )
    return result()
  }

  async function readTyped(rect, sn) {
    const { inputs, displays } = await readRect(sn, rect)
    const out = { inputs: {}, typed: {} }
    inputs.forEach((row, i) =>
      row.forEach((input, j) => {
        const id = cellId(rect.r0 + i, rect.c0 + j)
        out.inputs[id] = input
        out.typed[id] = withTypedFormat(input, displays[i][j])
      }),
    )
    return out
  }

  async function readInputs(rect, sn = currentSheet.value) {
    const out = {}
    if (!rect) return out
    const { inputs } = await readRect(sn, rect)
    for (let r = rect.r0; r <= rect.r1; r++)
      for (let c = rect.c0; c <= rect.c1; c++)
        out[cellId(r, c)] = inputs[r - rect.r0]?.[c - rect.c0] ?? ''
    return out
  }

  async function readEngineFormats(rect, sn) {
    const { inputs, numFmts } = await readRect(sn, rect, { numFmts: true })
    const out = {}
    numFmts.forEach((row, i) =>
      row.forEach((fmt, j) => {
        if (!/^general$/i.test(fmt) && inputs[i][j]) out[cellId(rect.r0 + i, rect.c0 + j)] = fmt
      }),
    )
    return out
  }

  async function readUsedFormats(rect, sn) {
    const used = await sheetExtent(sn)
    if (!used) return {}
    const r1 = Math.min(rect.r1, used.maxRow)
    const c1 = Math.min(rect.c1, used.maxCol)
    const isEmpty = r1 < rect.r0 || c1 < rect.c0
    if (isEmpty || (r1 - rect.r0 + 1) * (c1 - rect.c0 + 1) > MAX_FORMAT_CELLS) return {}
    return readEngineFormats({ ...rect, r1, c1 }, sn)
  }

  async function decimalFormats(rect, sn, delta) {
    const used = await sheetExtent(sn)
    if (!used) return {}
    const area = { ...rect, r1: Math.min(rect.r1, used.maxRow), c1: Math.min(rect.c1, used.maxCol) }
    if (area.r1 < area.r0 || area.c1 < area.c0) return {}
    const { displays, numFmts, numbers } = await readRect(sn, area, {
      numFmts: true,
      numbers: true,
    })
    const out = {}
    for (const id of numbers) {
      const p = parseCellId(id)
      if (!p) continue
      const [i, j] = [p.row - area.r0, p.col - area.c0]
      const own = numberFormatOf?.(id, sn)
      const display = displays[i]?.[j] ?? ''
      const shown = own ? String(applyNumberFmt(display, own)) : display
      const numberFormat = own || numFmtFromEngine(numFmts[i]?.[j], { dates: true })
      const next = steppedDecimals(numberFormat, shown, delta)
      if (next) out[id] = next
    }
    return out
  }

  async function readIds(ids, sn = currentSheet.value) {
    const out = {}
    const cells = []
    for (const id of ids) {
      const p = parseCellId(id)
      if (p) cells.push({ row: p.row + 1, col: p.col + 1 })
    }
    if (!engine || !cells.length) return out
    const res = await readCells({ sheet: sn, cells, what: ['input'] })
    for (const c of res.cells) out[cellId(c.row - 1, c.col - 1)] = c.input ?? ''
    return out
  }

  async function readInput(id, sn = currentSheet.value) {
    const known = inputAt(id, sn)
    if (known !== undefined) return known
    const p = parseCellId(id)
    if (!p) return ''
    return (await readInputs({ r0: p.row, c0: p.col, r1: p.row, c1: p.col }, sn))[id] ?? ''
  }

  function displayValue(id, sn = currentSheet.value) {
    const p = parseCellId(id)
    return p && engine ? engine.provider.getDisplay(sn, p.row + 1, p.col + 1) : ''
  }

  function isNumberAt(id, sn = currentSheet.value) {
    const p = parseCellId(id)
    return p && engine ? engine.provider.isNumber(sn, p.row + 1, p.col + 1) : undefined
  }

  function hasFinalValue(id, sn = currentSheet.value) {
    const p = parseCellId(id)
    if (!p || !engine) return true
    return !typing && engine.provider.hasFinalValue(sn, p.row + 1, p.col + 1)
  }

  let usedRaw = null
  let formulaRaw = null
  let usedSheet = null
  let usedIds = []
  let usedKeys = new Float64Array(0)
  let formulaKeys = new Float64Array(0)
  let usedMax = null
  let usedReading = false
  let usedStale = false
  function refreshUsedCells() {
    if (!engine) return
    if (usedReading) {
      usedStale = true
      return
    }
    usedReading = true
    const sn = currentSheet.value
    engine.client
      .usedAndFormulaCells({ sheet: sn })
      .then(({ cells, formulas }) => {
        if (currentSheet.value !== sn) return
        if (usedSheet !== sn || !sameCells(usedRaw, cells)) storeUsedCells(sn, cells)
        if (!sameCells(formulaRaw, formulas)) {
          formulaRaw = formulas
          formulaKeys = keysOf(formulas)
        }
        if (usedMax) onUsedExtent(usedMax)
        getGrid()?.scheduleRender?.()
        onUsedCells?.()
      })
      .catch((e) => {
        if (engine && currentSheet.value === sn)
          console.error('[sheets] reading used cells failed', e)
      })
      .finally(() => {
        usedReading = false
        if (usedStale) {
          usedStale = false
          refreshUsedCells()
        }
      })
  }

  function sameCells(a, b) {
    if (!a || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }

  function keysOf(cells) {
    const keys = new Float64Array(cells.length >> 1)
    let sorted = true
    for (let i = 0; i < cells.length; i += 2) {
      const key = cellKey(cells[i] - 1, cells[i + 1] - 1)
      if (i && keys[(i >> 1) - 1] > key) sorted = false
      keys[i >> 1] = key
    }
    if (!sorted) keys.sort()
    return keys
  }

  function storeUsedCells(sn, cells) {
    let maxRow = -1,
      maxCol = -1
    for (let i = 0; i < cells.length; i += 2) {
      if (cells[i] - 1 > maxRow) maxRow = cells[i] - 1
      if (cells[i + 1] - 1 > maxCol) maxCol = cells[i + 1] - 1
    }
    const keys = keysOf(cells)
    usedRaw = cells
    usedSheet = sn
    usedIds = null
    usedKeys = keys
    usedMax = keys.length ? { maxRow, maxCol } : null
  }

  function usedCellIds() {
    if (usedIds) return usedIds
    const ids = []
    const cells = usedRaw ?? []
    for (let i = 0; i < cells.length; i += 2) ids.push(cellId(cells[i] - 1, cells[i + 1] - 1))
    usedIds = ids
    return ids
  }

  function usedCellKeys() {
    return usedKeys
  }

  function formulaCellKeys() {
    return formulaKeys
  }

  let watched = null
  async function changedDisplays(sn, ids) {
    if (!engine) return []
    const { client } = engine
    const was = watched?.client === client && watched.sheet === sn ? watched.ids : null
    watched = { client, sheet: sn, ids }
    if (!ids.length && !was?.length) return []
    const cells =
      ids === was
        ? undefined
        : ids.flatMap((id) => {
            const p = parseCellId(id)
            return p ? [p.row + 1, p.col + 1] : []
          })
    const res = await client.changedDisplays({ sheet: sn, ...(cells && { cells }) })
    const out = []
    for (let i = 0; i < res.cells.length; i += 2)
      out.push({ sheet: sn, row: res.cells[i] - 1, col: res.cells[i + 1] - 1 })
    return out
  }

  function usedExtent() {
    return usedMax
  }

  async function sheetExtent(sn) {
    if (!engine) return null
    const { cells } = await engine.client.usedCells({ sheet: sn })
    let maxRow = -1,
      maxCol = -1
    for (let i = 0; i < cells.length; i += 2) {
      if (cells[i] - 1 > maxRow) maxRow = cells[i] - 1
      if (cells[i + 1] - 1 > maxCol) maxCol = cells[i + 1] - 1
    }
    return maxRow < 0 ? null : { maxRow, maxCol }
  }

  async function usedCells(sn) {
    if (!engine) return []
    const { cells } = await engine.client.usedCells({ sheet: sn })
    const used = []
    for (let i = 0; i < cells.length; i += 2)
      used.push({ row: cells[i] - 1, col: cells[i + 1] - 1 })
    return used
  }

  async function readWholeSheet(sn, opts = {}) {
    const ext = await sheetExtent(sn)
    if (!ext) return { inputs: [], displays: [], numFmts: [], numbers: new Set() }
    return readRect(sn, { r0: 0, c0: 0, r1: ext.maxRow, c1: ext.maxCol }, opts)
  }

  async function readUsedSheet(sn) {
    if (!engine) return { inputs: [], displays: [], numFmts: [] }
    const read = await readUsedCells(engine.client, sn, { dayFirst: isDayFirst() })
    const typedAt = typedInputs?.(sn)
    if (typedAt)
      read.inputs.forEach((row, r) =>
        row.forEach((input, c) => {
          if (input) row[c] = exactInput(input, typedAt(r, c))
        }),
      )
    return read
  }

  async function readFormulas() {
    if (!engine) return []
    const { client } = engine
    return Promise.all(
      client.sheets.map(async (sheet) => ({
        sheet,
        cells: (await client.formulaCells({ sheet })).cells,
      })),
    )
  }

  async function readDisplays(sn, rect) {
    return (await readRect(sn, rect)).displays
  }

  async function readSourceRange(sn, rect) {
    const ext = await sheetExtent(sn)
    const r1 = Math.min(rect.r1, ext?.maxRow ?? rect.r0)
    const c1 = Math.min(rect.c1, ext?.maxCol ?? rect.c0)
    return readDisplays(sn, { ...rect, r1: Math.max(r1, rect.r0), c1: Math.max(c1, rect.c0) })
  }

  function clearRect(sn, rect) {
    dispatch(
      command('clearContents', {
        sheet: sn,
        range: { r1: rect.r0 + 1, c1: rect.c0 + 1, r2: rect.r1 + 1, c2: rect.c1 + 1 },
      }),
    )
  }

  return {
    startEngine,
    stopEngine,
    engineClient,
    engineBytes,
    command,
    dispatch,
    setRoute,
    writeInputs,
    typeInputs,
    overwriteInputs,
    syncDefinedNames,
    resyncDefinedNames,
    inputAt,
    paintedInput,
    readCells,
    findCells,
    refreshShown,
    readRect,
    readInputs,
    readTyped,
    readEngineFormats,
    readUsedFormats,
    decimalFormats,
    readIds,
    readInput,
    displayValue,
    isNumberAt,
    hasFinalValue,
    hasTypedFormat,
    readTypedCells,
    refreshUsedCells,
    usedCellIds,
    usedCellKeys,
    formulaCellKeys,
    changedDisplays,
    usedExtent,
    sheetExtent,
    usedCells,
    readWholeSheet,
    readUsedSheet,
    readFormulas,
    readDisplays,
    readSourceRange,
    clearRect,
  }
}
