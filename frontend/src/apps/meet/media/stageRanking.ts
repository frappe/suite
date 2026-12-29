export interface StageMember {
  id: string
  video: boolean
}

export interface StageStanding {
  id: string
  speaking: boolean
  spokeAt: number
  handRaisedAt: string | null
  camera: boolean
  cameraTurn: number
}

const SAMPLE_MS = 250
const SPEECH_MS = 5 * SAMPLE_MS
const PAUSE_MS = 800
const QUIET_COST = 2 / 3

export class StageRanking {
  private standings: StageStanding[] = []
  private voices = new Map<string, { heardAt: number; voiced: number }>()
  private cameraTurn = 0

  constructor(private readonly publish: (standings: StageStanding[]) => void) {}

  inventory(members: StageMember[], hands: Record<string, string>): void {
    const present = new Map(members.map((member) => [member.id, member]))
    const known = new Map(this.standings.map((standing) => [standing.id, standing]))
    for (const id of this.voices.keys()) if (!present.has(id)) this.voices.delete(id)
    const ids = [
      ...this.standings.flatMap(({ id }) => (present.has(id) ? [id] : [])),
      ...members.flatMap(({ id }) => (known.has(id) ? [] : [id])),
    ]
    this.update(
      ids.map((id) => {
        const before = known.get(id)
        const camera = present.get(id)!.video
        return {
          id,
          speaking: before?.speaking ?? false,
          spokeAt: before?.spokeAt ?? 0,
          handRaisedAt: hands[id] ?? null,
          camera,
          cameraTurn: camera && !before?.camera ? ++this.cameraTurn : (before?.cameraTurn ?? 0),
        }
      }),
    )
  }

  hear(ids: string[]): void {
    const now = Date.now()
    const heard = new Set(ids)
    for (const [id, voice] of this.voices) {
      if (heard.has(id)) continue
      voice.voiced -= SAMPLE_MS * QUIET_COST
      if (voice.voiced <= 0 && now - voice.heardAt > PAUSE_MS) this.voices.delete(id)
    }
    for (const id of heard) {
      const voiced = Math.max(0, this.voices.get(id)?.voiced ?? 0) + SAMPLE_MS
      this.voices.set(id, { heardAt: now, voiced: Math.min(voiced, SPEECH_MS) })
    }
    this.update(
      this.standings.map((standing) => {
        const voice = this.voices.get(standing.id)
        const speaking =
          !!voice &&
          (standing.speaking ? now - voice.heardAt <= PAUSE_MS : voice.voiced >= SPEECH_MS)
        return speaking === standing.speaking ? standing : { ...standing, speaking, spokeAt: now }
      }),
    )
  }

  private update(standings: StageStanding[]): void {
    const changed =
      standings.length !== this.standings.length ||
      standings.some((standing, index) => {
        const before = this.standings[index]
        return (
          standing.id !== before.id ||
          standing.speaking !== before.speaking ||
          standing.handRaisedAt !== before.handRaisedAt ||
          standing.camera !== before.camera
        )
      })
    if (!changed) return
    this.standings = standings
    this.publish(standings)
  }
}
