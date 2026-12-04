interface Timer {
  id: number
  at: number
  work: () => void
}

const real = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  now: Date.now,
  random: Math.random,
  settle: globalThis.setImmediate,
}

export class Clock {
  now = 0
  private lastId = 0
  private readonly heap: Timer[] = []
  private readonly stopped = new Set<number>()

  install(random: () => number): void {
    const start = real.now()
    Date.now = () => start + this.now
    Math.random = random
    const set = (work: () => void, ms = 0) => this.after(ms, work)
    const clear = (id?: number) => void (id !== undefined && this.stopped.add(id))
    Object.assign(globalThis, { setTimeout: set, clearTimeout: clear })
  }

  uninstall(): void {
    Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout })
    Date.now = real.now
    Math.random = real.random
  }

  after(ms: number, work: () => void): number {
    return this.at(this.now + Math.max(0, ms), work)
  }

  at(at: number, work: () => void): number {
    const timer = { id: ++this.lastId, at, work }
    let i = this.heap.length
    while (i > 0) {
      const parent = (i - 1) >> 1
      const above = this.heap[parent]
      if (!above || isBefore(above, timer)) break
      this.heap[i] = above
      i = parent
    }
    this.heap[i] = timer
    return timer.id
  }

  private next(): Timer | undefined {
    const [top] = this.heap
    const last = this.heap.pop()
    if (!top || !last || !this.heap.length) return top
    let i = 0
    for (;;) {
      const [left, right] = [this.heap[2 * i + 1], this.heap[2 * i + 2]]
      if (!left) break
      const isRight = !!right && isBefore(right, left)
      const child = isRight ? right : left
      if (isBefore(last, child)) break
      this.heap[i] = child
      i = 2 * i + (isRight ? 2 : 1)
    }
    this.heap[i] = last
    return top
  }

  settle(): Promise<void> {
    return new Promise((resolve) => real.settle(() => resolve()))
  }

  async step(): Promise<boolean> {
    let timer = this.next()
    while (timer && this.stopped.delete(timer.id)) timer = this.next()
    if (!timer) return false
    this.now = Math.max(this.now, timer.at)
    timer.work()
    await this.settle()
    return true
  }
}

const isBefore = (a: Timer, b: Timer) => a.at < b.at || (a.at === b.at && a.id < b.id)
