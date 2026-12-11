import type { WorkbookClient } from './client.js'
import type { DisplayCache } from './display-cache.js'
import { MAX_VIEWPORT_CELLS } from './limits.js'

export interface CellProviderOptions {
  client: WorkbookClient
  cache: DisplayCache
  requestRender(): void
  overscanRows?: number
  overscanCols?: number
  isDayFirst?(): boolean
  onError?(error: unknown): void
}

export interface CellProvider {
  getDisplay(sheet: string, row: number, col: number): string
  getInput(sheet: string, row: number, col: number): string | undefined
  peekInput(sheet: string, row: number, col: number): string | undefined
  isNumber(sheet: string, row: number, col: number): boolean | undefined
  hasFinalValue(sheet: string, row: number, col: number): boolean
  dispose(): void
  refresh(): void
}

interface Box {
  sheet: string
  r1: number
  c1: number
  r2: number
  c2: number
}

export function createCellProvider({
  client,
  cache,
  requestRender,
  overscanRows = 50,
  overscanCols = 10,
  isDayFirst = () => false,
  onError = (e) => console.error('[sheets] readViewport failed', e),
}: CellProviderOptions): CellProvider {
  let missed: Box | null = null
  let scheduled = false
  let inFlight = false
  let disposed = false

  if (cache.version !== client.getVersion()) cache.clear(client.getVersion())

  const offVersion = client.onVersion((v) => {
    cache.clear(v)
    requestRender()
  })

  function getDisplay(sheet: string, row: number, col: number): string {
    const hit = cache.get(sheet, row, col)
    if (hit && cache.isFresh(sheet, row, col)) return hit.display
    noteMiss(sheet, row, col)
    return hit ? hit.display : ''
  }

  function getInput(sheet: string, row: number, col: number): string | undefined {
    const hit = cache.get(sheet, row, col)
    if (hit && cache.isFresh(sheet, row, col)) return hit.input
    noteMiss(sheet, row, col)
    return undefined
  }

  function noteMiss(sheet: string, row: number, col: number): void {
    if (!missed || missed.sheet !== sheet) {
      missed = { sheet, r1: row, c1: col, r2: row, c2: col }
    } else {
      missed.r1 = Math.min(missed.r1, row)
      missed.c1 = Math.min(missed.c1, col)
      missed.r2 = Math.max(missed.r2, row)
      missed.c2 = Math.max(missed.c2, col)
    }
    schedule()
  }

  function schedule(): void {
    if (scheduled || inFlight) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      void fetchMissed()
    })
  }

  async function fetchMissed(): Promise<void> {
    if (disposed || !missed) return
    const box = withOverscan(missed)
    missed = null
    inFlight = true
    const version = client.getVersion()
    const dayFirst = isDayFirst()
    const sheetExisted = client.sheets.includes(box.sheet)
    try {
      const result = await client.readViewport({
        ...box,
        includeInputs: true,
        includeNumbers: true,
        ...(dayFirst && { dayFirst }),
      })
      if (disposed || dayFirst !== isDayFirst()) return
      if (cache.fill(box.sheet, box.r1, box.c1, result, version)) requestRender()
    } catch (e) {
      const vanished = sheetExisted && !client.sheets.includes(box.sheet)
      if (!disposed && !vanished) onError(e)
    } finally {
      inFlight = false
      if (missed) schedule()
    }
  }

  function withOverscan(b: Box): Box {
    const r1 = Math.max(1, b.r1 - overscanRows)
    const c1 = Math.max(1, b.c1 - overscanCols)
    let r2 = b.r2 + overscanRows
    const c2 = b.c2 + overscanCols
    const width = c2 - c1 + 1
    const maxRows = Math.max(1, Math.floor(MAX_VIEWPORT_CELLS / width))
    if (r2 - r1 + 1 > maxRows) r2 = r1 + maxRows - 1
    return { sheet: b.sheet, r1, c1, r2, c2 }
  }

  return {
    getDisplay,
    getInput,
    peekInput: (sheet, row, col) => cache.get(sheet, row, col)?.input,
    isNumber(sheet, row, col) {
      const hit = cache.get(sheet, row, col)
      if (!hit) noteMiss(sheet, row, col)
      return hit && !hit.provisional ? !!hit.number : undefined
    },
    hasFinalValue(sheet, row, col) {
      const hit = cache.get(sheet, row, col)
      return !!hit && !hit.provisional && cache.isFresh(sheet, row, col)
    },
    refresh() {
      cache.clear(client.getVersion())
      requestRender()
    },
    dispose() {
      disposed = true
      offVersion()
    },
  }
}
