import type { DocumentThread } from '@/apps/drive'

import type { ThreadPlace, ThreadPlaces } from './places'

export interface ThreadRow {
  thread: DocumentThread
  quote: string
  where: string
}

const PLACE_WORDS = {
  document: '',
  text: '',
  unplaced: '',
  deleted: 'Text deleted',
} as const

type PlaceKey = keyof typeof PLACE_WORDS

const PLACE_ORDER = Object.keys(PLACE_WORDS)

const NOT_PLACED: ThreadPlace = { kind: 'arriving', quote: '' }

export function threadRows(threads: readonly DocumentThread[], places: ThreadPlaces | null) {
  if (!places) {
    return threads.map((thread): ThreadRow => ({ thread, quote: '', where: '' }))
  }

  const placed = threads.map((thread) => ({ thread, place: places.get(thread.name) ?? NOT_PLACED }))
  placed.sort((one, other) => comparePlaces(one.place, other.place))
  return placed.map(({ thread, place }): ThreadRow => ({
    thread,
    quote: quoteOf(place),
    where: PLACE_WORDS[placeKey(place)],
  }))
}

function placeKey(place: ThreadPlace): PlaceKey {
  if (place.kind === 'arriving') {
    return 'text'
  }

  return place.kind
}

function comparePlaces(one: ThreadPlace, other: ThreadPlace) {
  const byKind = PLACE_ORDER.indexOf(placeKey(one)) - PLACE_ORDER.indexOf(placeKey(other))
  return byKind || readingOrder(one) - readingOrder(other)
}

function readingOrder(place: ThreadPlace) {
  if (place.kind === 'text') {
    return place.from
  }

  return Number.MAX_SAFE_INTEGER
}

function quoteOf(place: ThreadPlace) {
  if ('quote' in place) {
    return place.quote
  }

  return ''
}
