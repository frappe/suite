import type { SavedCopy } from '../../copy'
import { Engine } from '../../engine'
import { NEW_TAB } from '../../ids'
import type { Box } from '../../objects'
import type { Step, Style } from '../../steps'
import { SharedWorkbook, type StepResult, type TabSize } from '../../workbook'
import type { SavedChange } from '../forms'
import { actionOf } from '../replica'
import { openSession, type Session } from '../session'
import type { Notice, SessionHost, SyncAnswer, SyncRequest } from '../types'
import { Clock } from './clock'
import { MemoryDevice } from './device'
import { answerRequest } from './http'
import { Judge, type Failure } from './judge'
import {
  act,
  luckOf,
  mixSeeds,
  type Act,
  type Luck,
  type PersonScript,
  type Script,
} from './people'
import { TestServer, type Push } from './server'

const COPY_EVERY = 25
const ENOUGH_MS = 400_000
const EVENTS_MAX = 60_000
const WARM_UP_MS = 1
const LOST = new TypeError('Failed to fetch')

class JobWorkbook extends SharedWorkbook {
  judge: Judge | null = null

  override step(step: Step): StepResult {
    this.judge?.beforeStep(step, this)
    const result = super.step(step)
    this.judge?.afterStep(step, result, this)
    return result
  }
}

export interface Extra {
  at: number
  work: (world: World) => void
}

export interface Result {
  failures: Failure[]
  world: World
  trace: string[]
  texts: Record<string, string>
  shown: Record<string, string>
  styles: Record<string, Style>
  merges: Record<string, Box[]>
  tabs: string[]
  sizes: Record<string, TabSize>
  refusals: string[]
  notices: { who: number; kind: Notice['kind'] }[]
}

function shownIn(workbook: SharedWorkbook) {
  const texts: Record<string, string> = {}
  const shown: Record<string, string> = {}
  const styles: Record<string, Style> = {}
  for (const { id, name, rows, cols } of workbook.lists.live())
    for (let row = 0; row < Math.min(rows.length, 90); row++)
      for (let col = 0; col < Math.min(cols.length, 14); col++) {
        const at: [string, string, string] = [id, rows.at(row) ?? '', cols.at(col) ?? '']
        const cell = `${name}!${String.fromCharCode(65 + col)}${row + 1}`
        const text = workbook.cellText(...at)
        const value = workbook.shown(...at)
        const style = workbook.style(...at)
        if (text) texts[cell] = text
        if (value) shown[cell] = value
        if (Object.keys(style).length) styles[cell] = style
      }
  return { texts, shown, styles }
}

function dump(workbook: SharedWorkbook) {
  workbook.evaluate()
  const { texts, shown } = shownIn(workbook)
  return JSON.stringify([workbook.save(0), { texts, shown }])
}

function difference(a: string, b: string): string | null {
  if (a === b) return null
  let at = 0
  while (a[at] === b[at]) at++
  return `${a.slice(Math.max(0, at - 120), at + 80)} | ${b.slice(Math.max(0, at - 120), at + 80)}`
}

const clone = <Value>(value: Value): Value => JSON.parse(JSON.stringify(value))

class Person {
  session: Session | null = null
  isOnline = true
  cut = 0
  private life = 0
  readonly notices: Notice[] = []
  private readonly device = new MemoryDevice()
  private readonly luck: Luck
  private readonly seen = new Set<string>()

  constructor(
    private readonly world: World,
    readonly script: PersonScript,
    readonly index: number,
  ) {
    this.luck = luckOf(mixSeeds(world.script.seed, 5, index))
  }

  get name(): string {
    return `p${this.index}`
  }

  private delay(): number {
    if (this.world.isWarmingUp) return 0
    if (this.script.delay !== undefined) return this.script.delay
    const slow = this.luck() < 0.06 ? 300 + this.luck() * 900 : 0
    return Math.round(15 + this.luck() * 105 + slow)
  }

  async open(): Promise<void> {
    const life = ++this.life
    const host: SessionHost = {
      node: 'sheet',
      user: this.name,
      request: (request) => this.request(request, () => this.life === life),
      joinRooms: () => {},
    }
    const opened = await openSession(host, this.device)
    if (opened.state !== 'open') return
    this.session = opened.session
    this.session.listen({
      noticed: (notice) => {
        this.notices.push(notice)
        for (const action of notice.actions) this.world.judge.noticed(action, notice.kind)
        const actions = notice.actions.map((action) => this.world.short(action)).join(' ')
        this.world.say(`${this.name} is told: ${notice.kind} ${actions}`)
      },
    })
    this.session.heard({ kind: 'joined' })
  }

  private request(request: SyncRequest, isOpen: () => boolean): Promise<SyncAnswer> {
    const { clock } = this.world
    const { cut } = this
    const isLost = this.luck() < 0.5
    return new Promise((resolve, reject) => {
      const fail = () => clock.after(1, () => isOpen() && reject(LOST))
      if (!this.isOnline) {
        fail()
        return
      }
      clock.after(this.delay(), () => {
        if (cut !== this.cut && isLost) {
          fail()
          return
        }
        const answer = this.world.serve(request, this.name)
        clock.after(this.delay(), () => {
          if (!isOpen()) return
          if (cut === this.cut) resolve(answer)
          else reject(LOST)
        })
      })
    })
  }

  act(one: Act): void {
    const { session, world } = this
    if (!session) {
      world.clock.after(200, () => this.act(one))
      return
    }
    act(session, one, {
      mix: world.script.mix,
      person: this.index,
      hasFaults: world.script.hasFaults,
      copies: [...world.copies.keys()],
    })
    this.observe(one.kind)
  }

  observe(kind = ''): void {
    for (const unsent of this.session?.replica.unsent ?? []) {
      const key = actionOf(unsent)
      if (this.seen.has(key)) continue
      this.seen.add(key)
      this.world.judge.acted(this.name, key, unsent)
      if (kind)
        this.world.say(
          `${this.name} ${kind} ${this.world.short(key)} at ${unsent.seen} ${JSON.stringify(unsent.form).slice(0, 500)}`,
        )
    }
  }

  hear(message: unknown): void {
    const { clock } = this.world
    const { cut } = this
    if (!this.isOnline || (!this.script.isSure && this.luck() < 0.02)) return
    clock.after(this.delay(), () => {
      if (cut === this.cut) this.session?.heard({ kind: 'changes', message })
    })
  }

  goOffline(): void {
    this.isOnline = false
    this.cut++
    this.world.say(`${this.name} offline`)
    this.session?.heard({ kind: 'offline' })
  }

  goOnline(): void {
    this.isOnline = true
    this.world.say(`${this.name} online`)
    this.session?.heard({ kind: 'online' })
    this.session?.heard({ kind: 'joined' })
  }

  reload(): void {
    const { session } = this
    if (!session) return
    this.observe()
    this.world.say(`${this.name} reloads with ${session.replica.unsent.length} unsent`)
    this.session = null
    this.life++
    session.stop()
    session.replica.free()
    const open = () =>
      void this.open().catch(() => {
        this.world.clock.after(500, open)
      })
    open()
  }

  get isQuiet(): boolean {
    const replica = this.session?.replica
    return !!replica && replica.rev === this.world.server.head && !replica.unsent.length
  }
}

export class World {
  readonly clock = new Clock()
  readonly server: TestServer
  readonly copies: Map<number, SavedCopy>
  readonly judge: Judge
  readonly refusals: string[] = []
  readonly people: Person[]
  readonly trace: string[] = []
  isWarmingUp = true
  private job: JobWorkbook
  private jobRev = 0
  private isJobStuck = false

  constructor(
    readonly script: Script,
    private readonly extras: readonly Extra[] = [],
  ) {
    this.copies = new Map([[0, script.start]])
    this.server = new TestServer(script.start.head.tabs, { maxChars: script.maxChars })
    this.job = this.openJob(script.start)
    this.judge = new Judge(this.job)
    this.job.judge = this.judge
    this.people = script.people.map((person, i) => new Person(this, person, i))
  }

  private openJob(copy: SavedCopy): JobWorkbook {
    return new JobWorkbook(copy, (rev) => this.copies.get(rev) ?? this.script.start)
  }

  say(line: string): void {
    this.trace.push(`${String(Math.round(this.clock.now)).padStart(6)} ${line}`)
  }

  short(action: string): string {
    const [sid, seq] = action.split(':')
    const browser = [...this.server.senders].find(([, sender]) => sender.sid === sid)?.[0]
    return `${browser ?? '?'}:${seq}`
  }

  serve(request: SyncRequest, who: string): SyncAnswer {
    return answerRequest(request, this.server, this.copies, (push) => this.push(push, who))
  }

  private push(push: Push, who: string) {
    const { server, judge } = this
    const before = server.head
    for (const person of this.people) person.observe()
    for (const { seq, tries } of push.changes) judge.pushed(this.keyOf(push.session, seq), tries)
    const reply = server.push(push)
    for (const [i, { refused, rev }] of reply.answers.entries()) {
      const sent = push.changes[i]
      if (refused) this.refusals.push(refused)
      const steps = refused ? '' : JSON.stringify(sent?.change.ops).slice(0, 500)
      this.say(`S ${who} ${push.session}:${sent?.seq} ${refused ?? `rev ${rev}`} ${steps}`)
    }
    if (server.head > before) this.announce(before)
    return reply
  }

  announce(after: number): void {
    const { epoch, head, lineage } = this.server
    const changes = clone(this.server.changes(after))
    this.runJob()
    for (const person of this.people) person.hear(clone({ lineage, epoch, head, changes }))
  }

  private keyOf(browser: number, seq: number): string {
    return `${this.server.senders.get(browser)?.sid ?? ''}:${seq}`
  }

  runJob(): void {
    while (!this.isJobStuck && this.jobRev < this.server.head) {
      const saved = this.server.log.get(this.jobRev + 1)
      if (!saved) break
      if (saved.session && saved.change.voids === undefined && !this.judgeOne(saved)) return
      this.jobRev = saved.rev
      if (this.jobRev % COPY_EVERY === 0) this.copyNow()
    }
  }

  private judgeOne(saved: SavedChange): boolean {
    const { judge, job } = this
    const held = this.script.hasFaults ? judge.save() : null
    judge.begin(saved, this.keyOf(saved.session, saved.seq))
    try {
      job.apply(clone(saved.change))
    } catch (error) {
      this.isJobStuck = true
      this.say(`the job can't apply ${saved.rev}: ${String(error)}`)
      if (held) judge.takeBack(held)
      else judge.fail('ENGINE', String(error), saved.change.ops)
      this.clock.after(200, () => this.void(saved.rev))
      return false
    }
    judge.end(job)
    const isSameList = JSON.stringify(this.server.lists) === JSON.stringify(job.lists)
    if (saved.rev === this.server.head && !isSameList)
      judge.fail('LISTS', "the server's lists are not the sheet's")
    return true
  }

  copyNow(): void {
    const copy = clone(this.job.save(this.jobRev))
    this.copies.set(this.jobRev, copy)
    this.server.copies.set(this.jobRev, copy.head.tabs)
  }

  private void(bad: number): void {
    const { server } = this
    const before = server.head
    server.void(bad)
    this.say(`S void ${bad} as ${server.head}, epoch ${server.epoch}`)
    const from = Math.max(...[...this.copies.keys()].filter((rev) => rev < bad))
    const copy = this.copies.get(from) ?? this.script.start
    this.job.judge = null
    this.job.free()
    this.job = this.openJob(copy)
    const voided = new Set([...server.log.values()].map(({ change }) => change.voids))
    for (const { rev, change } of server.changes(from))
      if (rev < bad && !voided.has(rev)) this.job.apply(clone(change))
    this.job.judge = this.judge
    this.jobRev = bad
    this.isJobStuck = false
    this.announce(before)
  }

  async run(): Promise<Result> {
    const tabs = { ...NEW_TAB }
    Object.assign(NEW_TAB, this.script.newTab)
    const { insertLines } = Engine.prototype
    if (this.script.hasFaults)
      Engine.prototype.insertLines = function (sheet, axis, pos, count) {
        if (axis === 'row' && count === 3) throw new Error('refused on purpose')
        insertLines.call(this, sheet, axis, pos, count)
      }
    this.clock.install(luckOf(mixSeeds(this.script.seed, 7)))
    try {
      await this.live()
      return this.result()
    } finally {
      this.clock.uninstall()
      Engine.prototype.insertLines = insertLines
      Object.assign(NEW_TAB, tabs)
      for (const { session } of this.people) {
        session?.stop()
        session?.replica.free()
      }
      this.job.free()
    }
  }

  private async live(): Promise<void> {
    const { clock, people } = this
    for (const person of people) {
      let isOpen = false
      void person.open().then(() => (isOpen = true))
      while (!isOpen) {
        await clock.settle()
        if (!isOpen && clock.now <= WARM_UP_MS) await clock.step()
      }
    }
    this.isWarmingUp = false
    let last = 0
    for (const person of people) {
      const { acts, offline, reloads } = person.script
      for (const one of acts) {
        clock.at(one.at, () => person.act(one))
        last = Math.max(last, one.at)
      }
      for (const [from, to] of offline) {
        clock.at(from, () => person.goOffline())
        clock.at(to, () => person.goOnline())
        last = Math.max(last, to)
      }
      for (const at of reloads) clock.at(at, () => person.reload())
      last = Math.max(last, ...reloads)
    }
    for (const { at, work } of this.extras) {
      clock.at(at, () => work(this))
      last = Math.max(last, at)
    }
    let events = 0
    while (clock.now < last + ENOUGH_MS && ++events < EVENTS_MAX) {
      await clock.step()
      for (const person of people) person.observe()
      const isOver = clock.now > last + 2000 && people.every((person) => person.isQuiet)
      if (isOver && this.jobRev === this.server.head) return
    }
    for (const person of people) {
      const replica = person.session?.replica
      const why = `${person.name} has ${replica?.unsent.length} unsent and is at ${replica?.rev} of ${this.server.head}`
      if (!person.isQuiet) this.judge.fail('STUCK', why)
    }
  }

  private result(): Result {
    const { judge, job, people } = this
    judge.finish()
    const all = dump(job)
    const fresh = this.openJob(clone(job.save(this.jobRev)))
    const others: [string, SharedWorkbook | undefined][] = people.map((person) => [
      person.name,
      person.session?.workbook,
    ])
    for (const [who, workbook] of [...others, ['opened again', fresh] as const]) {
      const different = workbook && difference(all, dump(workbook))
      if (different) judge.fail('DIFFERENT', `${who} has another sheet`, different)
    }
    fresh.free()
    const { texts, shown, styles } = shownIn(job)
    const merges = Object.fromEntries(
      job.lists.live().map(({ id, name }) => [name, job.merges(id)]),
    )
    return {
      failures: judge.failures,
      world: this,
      trace: this.trace,
      texts,
      shown,
      styles,
      merges,
      tabs: job.lists.live().map(({ name }) => name),
      sizes: Object.fromEntries(
        job.lists.live().map(({ id, name }) => [name, job.savedExtent(id)]),
      ),
      refusals: this.refusals,
      notices: people.flatMap(({ notices }, who) => notices.map(({ kind }) => ({ who, kind }))),
    }
  }
}
