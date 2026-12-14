import type { SharedStageState } from '../utils/sharedStage'

const SUSTAIN_MS = 1000
const ACTIVITY_LEASE_MS = 1600
const RECENT_MS = 120_000
const MAX_CAPACITY = 16
const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export interface StageMember {
  id: string
  video: boolean
}

export class StageRanking {
  private members: StageMember[] = []
  private hands: Record<string, string> = {}
  private candidates = new Map<string, { since: number; until: number }>()
  private recent = new Map<string, { turn: number; until: number }>()
  private active = new Set<string>()
  private turn = 0
  private slots: Record<string, string[]> = {}
  private arrivals = new Map<string, number>()
  private arrival = 0
  private timer?: ReturnType<typeof setTimeout>
  private state: SharedStageState = {
    epoch: 'local',
    protocolVersion: 1,
    version: 0,
    participantIds: [],
    activeSpeakerIds: [],
    presentationOrders: {},
  }

  constructor(
    private readonly publish: (state: SharedStageState) => void,
    private readonly now: () => number = Date.now,
  ) {}

  get snapshot(): SharedStageState {
    return this.state
  }

  inventory(members: StageMember[], hands: Record<string, string>): void {
    this.members = members
    this.hands = { ...hands }
    const ids = new Set(members.map((member) => member.id))
    for (const id of this.arrivals.keys()) if (!ids.has(id)) this.arrivals.delete(id)
    for (const id of [...ids].sort(compareIds))
      if (!this.arrivals.has(id)) this.arrivals.set(id, ++this.arrival)
    for (const map of [this.candidates, this.recent])
      for (const id of map.keys()) if (!ids.has(id)) map.delete(id)
    for (const id of this.active) if (!ids.has(id)) this.active.delete(id)
    this.reconcile()
  }

  activity(ids: string[]): void {
    const now = this.now()
    const current = new Set(ids)
    for (const id of this.candidates.keys()) if (!current.has(id)) this.candidates.delete(id)
    for (const id of current) {
      if (!this.members.some((member) => member.id === id)) continue
      const previous = this.candidates.get(id)
      this.candidates.set(id, {
        since: previous && previous.until > now ? previous.since : now,
        until: now + ACTIVITY_LEASE_MS,
      })
    }
    this.reconcile()
  }

  close(): void {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  private updateSlots(ids: string[]): void {
    for (let capacity = 1; capacity <= MAX_CAPACITY; capacity++) {
      const selected = ids.slice(0, capacity)
      const entrants = selected.filter((id) => !this.slots[capacity]?.includes(id))
      const next: (string | undefined)[] = (this.slots[capacity] ?? []).map((id) =>
        selected.includes(id) ? id : undefined,
      )
      for (let index = 0; index < selected.length; index++) {
        if (next[index]) continue
        if (entrants.length) next[index] = entrants.shift()
        else {
          const tail = next.findIndex((id, position) => position >= selected.length && !!id)
          if (tail >= 0) {
            next[index] = next[tail]
            next[tail] = undefined
          }
        }
      }
      this.slots[capacity] = next.slice(0, selected.length).filter((id): id is string => !!id)
    }
  }

  private priority(member: StageMember, active: Set<string>): number {
    if (active.has(member.id)) return member.video ? 0 : 1
    if (this.hands[member.id]) return 2
    if (this.recent.has(member.id)) return member.video ? 3 : 4
    return member.video ? 5 : 6
  }

  private reconcile = (): void => {
    this.close()
    const now = this.now()
    for (const [id, value] of this.candidates) if (value.until <= now) this.candidates.delete(id)
    for (const [id, value] of this.recent) if (value.until <= now) this.recent.delete(id)
    const active = new Set(
      [...this.candidates].flatMap(([id, candidate]) =>
        now - candidate.since >= SUSTAIN_MS ? [id] : [],
      ),
    )
    const promoted = [...active].filter((id) => !this.active.has(id)).sort(compareIds)
    if (promoted.length) {
      const turn = ++this.turn
      for (const id of promoted) this.recent.set(id, { turn, until: now + RECENT_MS })
    }
    for (const id of active) {
      const recent = this.recent.get(id)
      if (recent) recent.until = now + RECENT_MS
    }
    this.active = active
    const ids = [...this.members]
      .sort((a, b) => {
        const difference = this.priority(a, active) - this.priority(b, active)
        if (difference) return difference
        if (this.hands[a.id] && this.hands[b.id]) {
          const order = compareIds(this.hands[a.id], this.hands[b.id])
          if (order) return order
        }
        return (
          (this.recent.get(b.id)?.turn ?? 0) - (this.recent.get(a.id)?.turn ?? 0) ||
          this.arrivals.get(a.id)! - this.arrivals.get(b.id)!
        )
      })
      .map((member) => member.id)
    const rankingChanged =
      ids.length !== this.state.participantIds.length ||
      ids.some((id, index) => id !== this.state.participantIds[index])
    if (rankingChanged) this.updateSlots(ids)
    const activeIds = ids.filter((id) => active.has(id))
    if (
      rankingChanged ||
      activeIds.length !== this.state.activeSpeakerIds.length ||
      activeIds.some((id, index) => id !== this.state.activeSpeakerIds[index])
    ) {
      this.state = {
        epoch: this.state.epoch,
        protocolVersion: 1,
        version: this.state.version + 1,
        participantIds: ids,
        activeSpeakerIds: activeIds,
        presentationOrders: Object.fromEntries(
          Object.entries(this.slots).map(([capacity, order]) => [capacity, [...order]]),
        ),
      }
      this.publish(this.state)
    }
    const deadlines = [...this.candidates.values()]
      .flatMap((value) => [value.until, value.since + SUSTAIN_MS])
      .concat([...this.recent.values()].map((value) => value.until))
      .filter((time) => time > now)
    if (deadlines.length) this.timer = setTimeout(this.reconcile, Math.min(...deadlines) - now)
  }
}
