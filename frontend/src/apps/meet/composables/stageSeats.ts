import type { StageStanding } from '../media/stageRanking'

const RECENT_SPEECH_MS = 120_000

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

interface SeatedStage {
  seated: string[]
  hidden: string[]
}

export class StageSeats {
  private order: string[] = []
  private seated = new Set<string>()
  private makingRoom = new Set<string>()
  private pinned = new Set<string>()
  private answeredHands = new Map<string, string>()
  private cameraTurn = 0

  arrange(
    standings: readonly StageStanding[],
    capacity: number,
    pinnedIds: readonly string[],
  ): SeatedStage {
    const now = Date.now()
    const arrivals = new Map(standings.map(({ id }, index) => [id, index]))
    const byId = new Map(standings.map((standing) => [standing.id, standing]))
    const spokeRecently = (person: StageStanding) =>
      person.speaking || (person.spokeAt > 0 && now - person.spokeAt < RECENT_SPEECH_MS)
    const spokenAt = (person: StageStanding) => (spokeRecently(person) ? person.spokeAt : 0)
    const byHand = (a: string, b: string) =>
      compareText(byId.get(a)!.handRaisedAt!, byId.get(b)!.handRaisedAt!)
    const level = (person: StageStanding) => {
      if (person.speaking) return 0
      if (person.handRaisedAt) return 1
      if (spokeRecently(person)) return 2
      return person.camera ? 3 : 4
    }
    const byStanding = (a: string, b: string) => {
      const [left, right] = [byId.get(a)!, byId.get(b)!]
      return (
        level(left) - level(right) ||
        (level(left) === 1 ? byHand(a, b) : 0) ||
        spokenAt(right) - spokenAt(left)
      )
    }
    const byRank = (a: string, b: string) => byStanding(a, b) || arrivals.get(a)! - arrivals.get(b)!
    const waiting = () =>
      this.order
        .filter((id) => byId.has(id) && !this.seated.has(id) && !this.pinned.has(id))
        .sort(byRank)
    const seat = (id: string) => {
      this.seated.add(id)
      this.makingRoom.delete(id)
    }

    const pins = new Set(pinnedIds)
    const unpinned = [...this.pinned].filter((id) => !pins.has(id) && byId.has(id))
    this.seated = new Set([...unpinned, ...this.seated])
    this.pinned = pins
    for (const id of pins) {
      this.seated.delete(id)
      this.makingRoom.delete(id)
    }

    for (const id of this.order.filter((id) => !byId.has(id))) {
      const replacement = this.seated.delete(id)
        ? (waiting()[0] ??
          this.order.findLast((other) => this.seated.has(other) && byId.has(other)))
        : undefined
      const index = this.order.indexOf(id)
      const from = replacement ? this.order.indexOf(replacement) : -1
      if (replacement && (!this.seated.has(replacement) || from > index)) {
        this.order[index] = replacement
        this.order.splice(from, 1)
        seat(replacement)
      } else this.order.splice(index, 1)
      this.makingRoom.delete(id)
      this.answeredHands.delete(id)
    }
    const known = new Set(this.order)
    for (const { id } of standings) if (!known.has(id)) this.order.push(id)

    while (this.seated.size > capacity) {
      const last = [...this.seated].sort(byStanding).at(-1)!
      this.seated.delete(last)
      this.makingRoom.add(last)
    }
    while (this.seated.size < capacity) {
      const next = [...this.makingRoom].findLast((id) => byId.has(id)) ?? waiting()[0]
      if (!next) break
      seat(next)
    }

    const swapIn = (id: string, canYield: (person: StageStanding) => boolean) => {
      const loser = [...this.seated]
        .filter((other) => canYield(byId.get(other)!))
        .sort(byRank)
        .at(-1)
      if (!loser) return
      const [from, to] = [this.order.indexOf(id), this.order.indexOf(loser)]
      this.order[to] = id
      this.order[from] = loser
      this.seated.delete(loser)
      seat(id)
    }
    for (const id of waiting()) {
      const person = byId.get(id)!
      if (person.speaking) swapIn(id, (other) => !other.speaking)
      else if (person.handRaisedAt && this.answeredHands.get(id) !== person.handRaisedAt)
        swapIn(id, (other) => !other.speaking && !other.handRaisedAt)
      else if (person.cameraTurn > this.cameraTurn && person.camera)
        swapIn(id, (other) => !other.camera && !other.handRaisedAt && !spokeRecently(other))
    }
    for (const { id, handRaisedAt, cameraTurn } of standings) {
      this.cameraTurn = Math.max(this.cameraTurn, cameraTurn)
      if (!handRaisedAt) this.answeredHands.delete(id)
      else if (this.seated.has(id) || pins.has(id)) this.answeredHands.set(id, handRaisedAt)
    }

    const seated = this.order.filter((id) => this.seated.has(id))
    const isHandUp = (id: string) => !!byId.get(id)!.handRaisedAt
    return {
      seated: [...seated.filter(isHandUp).sort(byHand), ...seated.filter((id) => !isHandUp(id))],
      hidden: waiting(),
    }
  }
}
