import type { SavedCopy } from '../../copy'
import type { CopyPlace, Device, DeviceCopy, Leftover, ListsAt } from '../device'
import type { SavedChange } from '../forms'
import type { LandedText } from '../landed'
import type { Sender, StoredUnsent, Unsent } from '../replica'
import type { KeptEdits } from '../types'

interface Stored {
  from: Sender
  lineage: string
  texts: LandedText[]
  textsAt: ListsAt
  unsent: Map<number, StoredUnsent>
  lists: Map<number, ListsAt>
}

export class MemoryDevice implements Device {
  private held: DeviceCopy | null = null
  private readonly changes = new Map<number, SavedChange>()
  private readonly senders = new Map<string, Stored>()
  private readonly edits: KeptEdits[] = []

  async copy(): Promise<DeviceCopy | null> {
    if (!this.held) return null
    const changes: SavedChange[] = []
    for (let rev = this.held.copy.head.rev + 1; ; rev++) {
      const change = this.changes.get(rev)
      if (!change) return structuredClone({ ...this.held, changes })
      changes.push(change)
    }
  }

  async keepCopy(place: CopyPlace, copy: SavedCopy, changes: readonly SavedChange[]) {
    this.held = structuredClone({ ...place, copy, changes: [] })
    this.changes.clear()
    await this.keepChanges(place, changes)
  }

  async keepChanges({ epoch }: CopyPlace, changes: readonly SavedChange[]) {
    if (this.held?.epoch !== epoch) return
    for (const change of changes) this.changes.set(change.rev, structuredClone(change))
  }

  async forgetCopy() {
    this.held = null
    this.changes.clear()
  }

  private sender(from: Sender, lineage: string): Stored {
    const held = this.senders.get(from.sid) ?? {
      from: { ...from },
      lineage,
      texts: [],
      textsAt: { rev: 0, lists: [] },
      unsent: new Map<number, StoredUnsent>(),
      lists: new Map<number, ListsAt>(),
    }
    this.senders.set(from.sid, held)
    held.from = { ...from }
    return held
  }

  async leftovers(): Promise<Leftover[]> {
    return [...this.senders.values()].map(({ from, lineage, texts, textsAt, unsent, lists }) => {
      const known = [...unsent.values()].flatMap(({ rev }) => lists.get(rev) ?? [])
      const [first = textsAt] = [...known, ...(texts.length ? [textsAt] : [])].sort(
        (a, b) => a.rev - b.rev,
      )
      const work = { ...first, texts, textsRev: textsAt.rev, unsent: [...unsent.values()] }
      return structuredClone({ from, lineage, work })
    })
  }

  async keepUnsent(from: Sender, lineage: string, unsent: Unsent, at: ListsAt) {
    const held = this.sender(from, lineage)
    held.unsent.set(unsent.seq, structuredClone({ unsent, rev: at.rev }))
    held.lists.set(at.rev, structuredClone(at))
  }

  async dropUnsent({ sid }: Sender, seq: number) {
    this.senders.get(sid)?.unsent.delete(seq)
  }

  async keepSender(from: Sender, lineage: string) {
    this.sender(from, lineage)
  }

  onOtherTab() {}

  async keepTexts(from: Sender, lineage: string, textsAt: ListsAt, texts: LandedText[]) {
    Object.assign(this.sender(from, lineage), structuredClone({ textsAt, texts }))
  }

  async release({ sid }: Sender) {
    if (!this.senders.get(sid)?.unsent.size) this.senders.delete(sid)
  }

  async keep(edits: Omit<KeptEdits, 'id'>) {
    this.edits.push({ ...edits, id: String(this.edits.length) })
  }

  async kept(): Promise<KeptEdits[]> {
    return this.edits
  }

  async discard(id: string) {
    this.edits.splice(
      this.edits.findIndex((edits) => edits.id === id),
      1,
    )
  }
}
