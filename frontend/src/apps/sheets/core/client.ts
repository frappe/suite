import type { ExtendedCellStyle } from '@ironcalc/wasm'

import { CommandTypes, validateCommand, type Command } from './commands.js'
import type { FoundCell, NumberSpan, RangeStats } from './workbook.js'
import type { ApplyResult, CellRead, ReadWhat, WorkerResponse } from './worker.js'

function isWorkerResponse(value: unknown): value is WorkerResponse {
  if (!value || typeof value !== 'object' || !('reqId' in value) || typeof value.reqId !== 'number')
    return false
  if (!('error' in value)) return 'result' in value
  const error = value.error
  return (
    !!error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string' &&
    (!('fatal' in error) || error.fatal === undefined || error.fatal === true)
  )
}

export interface WorkerPort {
  postMessage(message: unknown): void
  onmessage: ((event: MessageEvent) => void) | null
  onerror?: ((event: ErrorEvent) => void) | null
  onmessageerror?: ((event: MessageEvent) => void) | null
  terminate?(): void
}

export interface EchoTarget {
  setProvisional(sheet: string, row: number, col: number, display: string): void
  settleProvisional(sheet: string, row: number, col: number, applied: boolean): void
}

export interface ClientOptions {
  snapshotBytes?: Uint8Array | null
  name?: string
  locale?: string
  timezone?: string
  port?: WorkerPort
  echo?: EchoTarget
}

interface InitPayload {
  snapshotBytes: Uint8Array | null
  name?: string
  locale?: string
  timezone?: string
}

export interface ViewportArgs {
  sheet: string
  r1: number
  c1: number
  r2: number
  c2: number
  includeStyles?: boolean
  includeNumFmts?: boolean
  includeInputs?: boolean
  includeNumbers?: boolean
  dayFirst?: boolean
}

export interface ViewportResult {
  values: string[][]
  styles?: ExtendedCellStyle[][]
  numFmts?: string[][]
  inputs?: string[][]
  numbers?: number[]
}

export interface ReadCellsArgs {
  sheet: string
  cells: { row: number; col: number }[]
  what: ReadWhat[]
  dayFirst?: boolean
}

export interface CommandFailure {
  command: Command
  error: string
}

export class WorkerRequestError extends Error {
  command: unknown

  constructor(message: string, command?: unknown) {
    super(message)
    this.name = 'WorkerRequestError'
    this.command = command ?? null
  }
}

export interface RestoreOptions {
  dropDefinedNames?: boolean
}

export interface WorkbookClient {
  readonly sheets: string[]
  onSheets(cb: (sheets: string[]) => void): () => void
  dispatch(cmd: unknown): void
  onVersion(cb: (version: number) => void): () => void
  onCommandError(cb: (failure: CommandFailure) => void): () => void
  getVersion(): number
  readViewport(args: ViewportArgs): Promise<ViewportResult>
  readCells(args: ReadCellsArgs): Promise<{ cells: CellRead[] }>
  findCells(args: {
    sheet: string
    query: string
    dayFirst?: boolean
    all?: boolean
  }): Promise<{ cells: FoundCell[] }>
  formulaCells(args: { sheet: string }): Promise<{ cells: FoundCell[] }>
  usedCells(args: { sheet: string }): Promise<{ cells: number[] }>
  usedAndFormulaCells(args: { sheet: string }): Promise<{ cells: number[]; formulas: number[] }>
  changedDisplays(args: { sheet: string; cells?: number[] }): Promise<{ cells: number[] }>
  rangeStats(args: {
    sheet: string
    r1: number
    c1: number
    r2: number
    c2: number
  }): Promise<RangeStats>
  numberSpan(args: {
    sheet: string
    r1: number
    c1: number
    r2: number
    c2: number
  }): Promise<NumberSpan>
  toBytes(): Promise<Uint8Array>
  snapshot(): Promise<Uint8Array>
  restore(bytes: Uint8Array | Promise<Uint8Array>, options?: RestoreOptions): Promise<void>
  idle(): Promise<void>
  refresh(): Promise<void>
  onCrash(cb: (reason: string) => void): () => void
  terminate(): void
}

function spawnWorker(): WorkerPort {
  return new Worker(new URL('./worker-entry.ts', import.meta.url), { type: 'module' })
}

export async function createWorkbookClient(options: ClientOptions = {}): Promise<WorkbookClient> {
  const port = options.port ?? spawnWorker()
  const echo = options.echo ?? null

  let nextReqId = 1
  let terminated = false
  let crashReason: string | null = null
  const crashListeners = new Set<(reason: string) => void>()
  const waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>()

  function crash(reason: string): void {
    if (terminated) return
    terminated = true
    crashReason = reason
    port.terminate?.()
    for (const entry of waiting.values()) entry.reject(new WorkerRequestError(reason))
    waiting.clear()
    for (const cb of crashListeners) cb(reason)
  }

  port.onmessage = (event: MessageEvent) => {
    const res: unknown = event.data
    if (!isWorkerResponse(res)) {
      crash('worker sent an invalid response')
      return
    }
    const entry = waiting.get(res.reqId)
    if (entry) {
      waiting.delete(res.reqId)
      if ('error' in res) entry.reject(new WorkerRequestError(res.error.message, res.error.command))
      else entry.resolve(res.result)
    }
    if ('error' in res && res.error.fatal) crash(res.error.message)
  }
  port.onerror = (event: ErrorEvent) => crash(`worker error: ${event.message || 'unknown'}`)
  port.onmessageerror = () => crash('worker sent a message that could not be read')

  function request<T>(type: string, payload: unknown = {}): Promise<T> {
    if (terminated)
      return Promise.reject(new WorkerRequestError(crashReason ?? 'worker terminated'))
    const reqId = nextReqId++
    return new Promise<T>((resolve, reject) => {
      // SAFETY: waiting is keyed by the unique reqId for this request<T>; only its matching worker response resolves this callback, with the operation's declared result.
      waiting.set(reqId, { resolve: resolve as (v: unknown) => void, reject })
      port.postMessage({ reqId, type, payload })
    })
  }

  const initPayload: InitPayload = { snapshotBytes: options.snapshotBytes ?? null }
  if (options.name !== undefined) initPayload.name = options.name
  if (options.locale !== undefined) initPayload.locale = options.locale
  if (options.timezone !== undefined) initPayload.timezone = options.timezone
  const init = await request<{ version: number; sheets: string[] }>('init', initPayload)

  let version = init.version
  const versionListeners = new Set<(version: number) => void>()
  const errorListeners = new Set<(failure: CommandFailure) => void>()
  let sheets = init.sheets
  const sheetListeners = new Set<(sheets: string[]) => void>()

  function setSheets(next: string[] | undefined): void {
    if (!next || next.join('\u0000') === sheets.join('\u0000')) return
    sheets = next
    for (const cb of sheetListeners) cb(next)
  }

  function setVersion(v: number): void {
    if (v === version) return
    version = v
    for (const cb of versionListeners) cb(v)
  }

  function echoedCell(command: Command): { sheet: string; row: number; col: number } | null {
    if (command.type === CommandTypes.setInput) return command.payload
    if (command.type !== CommandTypes.clearContents) return null
    const { sheet, range } = command.payload
    if (range.r1 !== range.r2 || range.c1 !== range.c2) return null
    return { sheet, row: range.r1, col: range.c1 }
  }

  function settle(batch: Command[], results: ApplyResult[] | null): void {
    if (!echo) return
    batch.forEach((command, i) => {
      const cell = echoedCell(command)
      if (cell) echo.settleProvisional(cell.sheet, cell.row, cell.col, !!results?.[i]?.ok)
    })
  }

  function reportFailure(command: Command, error: string): void {
    for (const cb of errorListeners) cb({ command, error })
  }

  interface RestoreJob {
    restore: Uint8Array | Promise<Uint8Array>
    options: RestoreOptions
    done(error?: Error): void
  }
  interface SnapshotJob {
    snapshot: true
    resolve(bytes: Uint8Array): void
    reject(error: Error): void
  }
  type Job = Command | RestoreJob | SnapshotJob
  const isRestore = (job: Job): job is RestoreJob => 'restore' in job
  const isSnapshot = (job: Job): job is SnapshotJob => 'snapshot' in job
  const isControl = (job: Job): job is RestoreJob | SnapshotJob => isRestore(job) || isSnapshot(job)

  const queue: Job[] = []
  let mutations = 0
  let lastSnapshot: { at: number; bytes: Promise<Uint8Array> } | null = null
  let inFlight = false
  let flushScheduled = false
  let idleWaiters: (() => void)[] = []

  function dispatch(input: unknown): void {
    const cmd = validateCommand(input)
    const cell = echoedCell(cmd)
    if (echo && cell) {
      const input = cmd.type === CommandTypes.setInput ? cmd.payload.input : ''
      echo.setProvisional(cell.sheet, cell.row, cell.col, input)
    }
    queue.push(cmd)
    mutations++
    scheduleFlush()
  }

  function scheduleFlush(): void {
    if (flushScheduled) return
    flushScheduled = true
    queueMicrotask(() => {
      flushScheduled = false
      void flush()
    })
  }

  async function flush(): Promise<void> {
    if (inFlight) return
    if (queue.length === 0) {
      const waiters = idleWaiters
      idleWaiters = []
      for (const resolve of waiters) resolve()
      return
    }
    inFlight = true
    const head = queue[0]
    if (head && isSnapshot(head)) {
      queue.shift()
      try {
        head.resolve((await request<{ bytes: Uint8Array }>('toBytes')).bytes)
      } catch (e) {
        head.reject(e instanceof Error ? e : new Error(String(e)))
      } finally {
        inFlight = false
      }
      await flush()
      return
    }
    if (head && isRestore(head)) {
      queue.shift()
      try {
        const res = await request<{ version: number; sheets: string[] }>('restore', {
          bytes: await head.restore,
          ...head.options,
        })
        setSheets(res.sheets)
        setVersion(res.version)
        head.done()
      } catch (e) {
        head.done(e instanceof Error ? e : new Error(String(e)))
      } finally {
        inFlight = false
      }
      await flush()
      return
    }
    const stop = queue.findIndex(isControl)
    const batch = queue.splice(0, stop === -1 ? queue.length : stop)
    if (!batch.every((job): job is Command => !isControl(job)))
      throw new Error('Worker command batch contains a control job')
    try {
      const res = await request<{
        version: number
        results: ApplyResult[]
        sheets?: string[]
      }>('apply', {
        commands: batch,
      })
      settle(batch, res.results)
      res.results.forEach((r, i) => {
        const command = batch[i]
        if (!r.ok && command) reportFailure(command, r.error ?? 'unknown error')
      })
      setSheets(res.sheets)
      setVersion(res.version)
    } catch (e) {
      settle(batch, null)
      const message = e instanceof Error ? e.message : String(e)
      for (const command of batch) reportFailure(command, message)
    } finally {
      inFlight = false
    }
    await flush()
  }

  function idle(): Promise<void> {
    if (!inFlight && queue.length === 0 && !flushScheduled) return Promise.resolve()
    return new Promise((resolve) => idleWaiters.push(resolve))
  }

  return {
    get sheets() {
      return sheets
    },
    onSheets(cb) {
      sheetListeners.add(cb)
      return () => sheetListeners.delete(cb)
    },
    dispatch,
    onVersion(cb) {
      versionListeners.add(cb)
      return () => versionListeners.delete(cb)
    },
    onCommandError(cb) {
      errorListeners.add(cb)
      return () => errorListeners.delete(cb)
    },
    getVersion: () => version,
    async readViewport(args) {
      await idle()
      return request<ViewportResult>('readViewport', args)
    },
    async readCells(args) {
      await idle()
      return request<{ cells: CellRead[] }>('readCells', args)
    },
    async usedCells(args) {
      await idle()
      return request<{ cells: number[] }>('usedCells', args)
    },
    async usedAndFormulaCells(args) {
      await idle()
      return request<{ cells: number[]; formulas: number[] }>('usedAndFormulaCells', args)
    },
    async changedDisplays(args) {
      await idle()
      return request<{ cells: number[] }>('changedDisplays', args)
    },
    async rangeStats(args) {
      await idle()
      return request<RangeStats>('rangeStats', args)
    },
    async numberSpan(args) {
      await idle()
      return request<NumberSpan>('numberSpan', args)
    },
    async findCells(args) {
      await idle()
      return request<{ cells: FoundCell[] }>('findCells', args)
    },
    async formulaCells(args) {
      await idle()
      return request<{ cells: FoundCell[] }>('formulaCells', args)
    },
    snapshot() {
      if (lastSnapshot?.at === mutations) return lastSnapshot.bytes
      const bytes = new Promise<Uint8Array>((resolve, reject) => {
        queue.push({ snapshot: true, resolve, reject })
        scheduleFlush()
      })
      const taken = { at: mutations, bytes }
      lastSnapshot = taken
      bytes.catch(() => {
        if (lastSnapshot === taken) lastSnapshot = null
      })
      return bytes
    },
    restore(bytes, options = {}) {
      mutations++
      return new Promise<void>((resolve, reject) => {
        queue.push({ restore: bytes, options, done: (e) => (e ? reject(e) : resolve()) })
        scheduleFlush()
      })
    },
    async toBytes() {
      await idle()
      return (await request<{ bytes: Uint8Array }>('toBytes')).bytes
    },
    idle,
    async refresh() {
      const res = await request<{ version: number; sheets?: string[] }>('apply', { commands: [] })
      sheets = res.sheets ?? sheets
      for (const cb of sheetListeners) cb(sheets)
      setVersion(res.version)
    },
    onCrash(cb) {
      crashListeners.add(cb)
      return () => crashListeners.delete(cb)
    },
    terminate() {
      terminated = true
      port.terminate?.()
      for (const entry of waiting.values())
        entry.reject(new WorkerRequestError('worker terminated'))
      waiting.clear()
    },
  }
}
