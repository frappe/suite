export type Axis = 'row' | 'col'
export type Run = [browser: number, first: number, count: number]
export type LineRun = [browser: number, first: number, count: number, alive: 0 | 1]

export const GRID: Record<Axis, number> = { row: 1_048_576, col: 16_384 }
export const NEW_TAB: Record<Axis, number> = { row: 500_000, col: 8_192 }

const makeId = (browser: number, n: number) => `${browser}.${n}`

function parseId(id: string): [browser: number, n: number] {
  const dot = id.indexOf('.')
  return [Number(id.slice(0, dot)), Number(id.slice(dot + 1))]
}

function pushRun(out: Run[], browser: number, first: number, count: number) {
  const last = out.at(-1)
  if (last && last[0] === browser && last[1] + last[2] === first) last[2] += count
  else out.push([browser, first, count])
}

export function toRuns(ids: Iterable<string>): Run[] {
  const out: Run[] = []
  for (const id of ids) pushRun(out, ...parseId(id), 1)
  return out
}

export function sortedRuns(ids: Iterable<string>): Run[] {
  const out: Run[] = []
  const parsed = [...ids].map(parseId).sort(([a, n], [b, m]) => a - b || n - m)
  for (const [browser, n] of parsed) pushRun(out, browser, n, 1)
  return out
}

export function fromRuns(runs: readonly Run[]): string[] {
  const out: string[] = []
  for (const [browser, first, count] of runs)
    for (let i = 0; i < count; i++) out.push(makeId(browser, first + i))
  return out
}

export function runsHave(runs: readonly Run[], id: string): boolean {
  const [browser, n] = parseId(id)
  return runs.some((run) => run[0] === browser && n >= run[1] && n < run[1] + run[2])
}

interface Place {
  run: number
  offset: number
  slot: number
  alive: boolean
}

interface LineIndex {
  length: number
  starts: number[]
  byBrowser: Map<number, number[]>
}

function lastAtOrBelow(length: number, keyAt: (i: number) => number, key: number): number {
  let lo = 0
  let hi = length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (keyAt(mid) <= key) lo = mid
    else hi = mid - 1
  }
  return lo
}

export class Line {
  private runs: LineRun[]
  private built: LineIndex | null = null

  constructor(runs: readonly LineRun[]) {
    this.runs = runs.map(([browser, first, count, alive]) => [browser, first, count, alive])
  }

  clone(): Line {
    return new Line(this.runs)
  }

  toJSON(): LineRun[] {
    return this.clone().runs
  }

  get length(): number {
    return this.index().length
  }

  at(pos: number): string | null {
    const { starts, length } = this.index()
    if (pos < 0 || pos >= length) return null
    const i = lastAtOrBelow(starts.length, (k) => starts[k] ?? 0, pos)
    const run = this.runs[i]
    return run ? makeId(run[0], run[1] + pos - (starts[i] ?? 0)) : null
  }

  find(id: string): Place | null {
    const [browser, n] = parseId(id)
    const { byBrowser, starts } = this.index()
    const own = byBrowser.get(browser)
    if (!own) return null
    const firstOf = (k: number) => this.runs[own[k] ?? 0]?.[1] ?? 0
    const i = own[lastAtOrBelow(own.length, firstOf, n)] ?? 0
    const run = this.runs[i]
    if (!run || n < run[1] || n >= run[1] + run[2]) return null
    const offset = n - run[1]
    const start = starts[i] ?? 0
    return { run: i, offset, slot: run[3] ? start + offset : start, alive: run[3] === 1 }
  }

  pos(id: string): number {
    const place = this.find(id)
    return place?.alive ? place.slot : -1
  }

  between(from: number, to: number): Run[] {
    const out: Run[] = []
    const { starts } = this.index()
    this.runs.forEach(([browser, first, count, alive], i) => {
      const start = starts[i] ?? 0
      const lo = Math.max(from, start)
      const hi = Math.min(to, start + count - 1)
      if (alive && lo <= hi) pushRun(out, browser, first + lo - start, hi - lo + 1)
    })
    return out
  }

  deadOf(wanted: readonly Run[]): { slot: number; count: number }[] {
    const { starts } = this.index()
    return this.runs.flatMap(([browser, first, count, alive], i) => {
      if (alive) return []
      const parts: { slot: number; count: number }[] = []
      for (const run of wanted) {
        const both = Math.min(first + count, run[1] + run[2]) - Math.max(first, run[1])
        if (run[0] === browser && both > 0) parts.push({ slot: starts[i] ?? 0, count: both })
      }
      return parts
    })
  }

  insert(before: string | null, [browser, first, count]: Run): void {
    const at = this.gapBefore(before)
    this.runs.splice(at, 0, [browser, first, count, 1])
    this.join()
  }

  mark(runs: readonly Run[], alive: 0 | 1): Run[] {
    const changed: Run[] = []
    for (const named of runs)
      for (let i = 0; i < this.runs.length; i++) {
        if (this.runs[i]?.[3] === alive) continue
        const part = this.cutOut(i, named)
        if (!part) continue
        part.run[3] = alive
        changed.push([part.run[0], part.run[1], part.run[2]])
      }
    this.join()
    return changed
  }

  move(runs: readonly Run[], before: string | null): void {
    const taken: LineRun[] = []
    for (const named of runs) {
      const parts: LineRun[] = []
      for (let i = 0; i < this.runs.length; i++) {
        const part = this.cutOut(i, named)
        if (!part) continue
        this.runs.splice(part.at, 1)
        parts.push(part.run)
        i = part.at - 1
      }
      taken.push(...parts.sort((a, b) => a[1] - b[1]))
    }
    this.built = null
    const at = this.gapBefore(before)
    this.runs.splice(at, 0, ...taken)
    this.join()
  }

  private cutOut(i: number, [browser, first, count]: Run): { at: number; run: LineRun } | null {
    const run = this.runs[i]
    if (!run || run[0] !== browser) return null
    const lo = Math.max(first, run[1])
    const hi = Math.min(first + count, run[1] + run[2])
    if (lo >= hi) return null
    const at = this.split(i, lo - run[1])
    this.split(at, hi - lo)
    const part = this.runs[at]
    return part ? { at, run: part } : null
  }

  private split(i: number, offset: number): number {
    const run = this.runs[i]
    if (!run || offset <= 0) return i
    const [browser, first, count, alive] = run
    if (offset < count)
      this.runs.splice(
        i,
        1,
        [browser, first, offset, alive],
        [browser, first + offset, count - offset, alive],
      )
    return i + 1
  }

  private gapBefore(id: string | null): number {
    const place = id === null ? null : this.find(id)
    return place ? this.split(place.run, place.offset) : this.runs.length
  }

  private join(): void {
    const out: LineRun[] = []
    for (const run of this.runs) {
      const last = out.at(-1)
      if (last && last[0] === run[0] && last[3] === run[3] && last[1] + last[2] === run[1])
        last[2] += run[2]
      else out.push(run)
    }
    this.runs = out
    this.built = null
  }

  private index(): LineIndex {
    if (this.built) return this.built
    const starts: number[] = []
    const byBrowser = new Map<number, number[]>()
    let length = 0
    this.runs.forEach(([browser, , count, alive], i) => {
      starts.push(length)
      if (alive) length += count
      const own = byBrowser.get(browser)
      if (own) own.push(i)
      else byBrowser.set(browser, [i])
    })
    const firstOf = (i: number) => this.runs[i]?.[1] ?? 0
    for (const own of byBrowser.values()) own.sort((a, b) => firstOf(a) - firstOf(b))
    this.built = { length, starts, byBrowser }
    return this.built
  }
}
