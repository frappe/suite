import type { CredentialGrouper } from '@/apps/drive'
import type { RequestContext } from '@/platform/transport'

export interface CompositeReference {
  reference: string
  index: number
  presentation: string | null
}

export interface ManifestReference extends CompositeReference {
  node: string | null
}
export interface CompositeManifest {
  presentation: string
  node: string
  modified: string
  group_limit: number
  references: ManifestReference[]
}
export interface CompositeAnswer extends CompositeReference {
  readable: boolean
  node: string | null
  composite: boolean | null
  slides: unknown[] | null
  savedStateFailed?: boolean
}
export type CompositeItem = ManifestReference & {
  status: 'loading' | 'ready' | 'unreadable' | 'failed'
  answer?: CompositeAnswer
}
interface CompositeGroupResponse {
  references: CompositeAnswer[]
}

interface LoadGroup {
  references: string[]
  context: RequestContext
}

type Grouper = Pick<CredentialGrouper, 'group' | 'context'>
function statusOf(answer: CompositeAnswer | undefined): CompositeItem['status'] {
  if (answer?.savedStateFailed) {
    return 'failed'
  }

  return answer?.readable ? 'ready' : 'unreadable'
}

export class CompositeGroupLoader {
  readonly items: CompositeItem[]
  constructor(
    private readonly manifest: CompositeManifest,
    private readonly grouper: Grouper,
    private readonly request: (
      references: string[],
      context: RequestContext,
    ) => Promise<CompositeGroupResponse>,
    private readonly changed: (items: readonly CompositeItem[]) => void = () => {},
  ) {
    this.items = [...manifest.references]
      .sort((left, right) => left.index - right.index)
      .map((reference) => ({
        ...reference,
        status: 'loading',
      }))
  }
  async load(): Promise<readonly CompositeItem[]> {
    const groups: LoadGroup[] = []
    for (let start = 0; start < this.items.length; start += this.manifest.group_limit) {
      groups.push(...this.split(this.items.slice(start, start + this.manifest.group_limit)))
    }
    await Promise.all(groups.map((group) => this.loadGroup(group)))
    return this.items
  }

  private split(items: readonly CompositeItem[]): LoadGroup[] {
    const nodes = items.flatMap((item) => (item.node ? [item.node] : []))
    const credentialGroups = nodes.length ? this.grouper.group(nodes) : []
    const groups: LoadGroup[] = credentialGroups.map((group) => ({
      references: [],
      context: group.context,
    }))
    if (!groups.length)
      groups.push({
        references: [],
        context: this.grouper.context,
      })
    let current = 0
    let left = credentialGroups[0]?.nodeIds.length ?? 0
    for (const item of items) {
      if (item.node) {
        while (left === 0 && current < credentialGroups.length - 1) {
          current += 1
          left = credentialGroups[current].nodeIds.length
        }
        left -= 1
      }
      groups[current].references.push(item.reference)
    }
    return groups
  }
  private async loadGroup(group: LoadGroup): Promise<void> {
    try {
      const response = await this.request(group.references, group.context)
      const answers = new Map(response.references.map((row) => [row.reference, row]))
      for (const reference of group.references) {
        const item = this.items.find((candidate) => candidate.reference === reference)
        if (!item) continue
        const answer = answers.get(reference)
        item.answer = answer
        item.status = statusOf(answer)
      }
    } catch {
      for (const reference of group.references) {
        const item = this.items.find((candidate) => candidate.reference === reference)
        if (!item) continue
        item.status = 'failed'
      }
    }
    this.changed(this.items)
  }
}
export interface MergedCompositeSlide {
  reference: string
  index: number
  status: CompositeItem['status']
  slide: unknown | null
}
export function mergeCompositeSlides(items: readonly CompositeItem[]): MergedCompositeSlide[] {
  return items.flatMap((item) => {
    if (item.status === 'ready' && item.answer?.slides?.length) {
      return item.answer.slides.map((slide) => ({
        reference: item.reference,
        index: item.index,
        status: item.status,
        slide,
      }))
    }
    return [
      {
        reference: item.reference,
        index: item.index,
        status: item.status,
        slide: null,
      },
    ]
  })
}

export interface CompositePlace {
  reference: string
  offset: number
}
export function placeAt(
  merged: readonly MergedCompositeSlide[],
  index: number,
): CompositePlace | null {
  const entry = merged[index]
  if (!entry) return null
  let offset = 0
  while (index - offset - 1 >= 0 && merged[index - offset - 1]!.reference === entry.reference)
    offset += 1
  return {
    reference: entry.reference,
    offset,
  }
}

export function indexOfPlace(
  merged: readonly MergedCompositeSlide[],
  place: CompositePlace,
): number {
  const first = merged.findIndex((entry) => entry.reference === place.reference)
  if (first < 0) return 0
  let last = first
  while (merged[last + 1]?.reference === place.reference) last += 1
  return Math.min(first + place.offset, last)
}
