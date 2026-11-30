import { Extension } from '@tiptap/core'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type StateField,
} from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

import type { DocumentThread, ThreadPlace, ThreadPlaces } from '@/apps/drive'

import { placeThread } from './places'

export type { ThreadPlaces }

interface Highlights {
  places: ThreadPlaces
  decorations: DecorationSet
  isStale: boolean
}

interface HighlightOptions {
  threads: () => readonly DocumentThread[]
  drafts: () => readonly string[]
  onPlaced: (places: ThreadPlaces) => void
  open: () => string | null
  lit: () => string | null
  onOpened: (name: string) => void
}

interface Shown {
  open: string | null
  lit: string | null
}

const highlightsKey = new PluginKey<Highlights>('threadHighlights')

function highlightsState(
  threads: () => readonly DocumentThread[],
  drafts: () => readonly string[],
  shown: () => Shown,
): StateField<Highlights> {
  return {
    init: (_, state) => highlights(state, threads(), drafts(), shown()),
    apply: (transaction, previous, _, state) => {
      if (transaction.getMeta(highlightsKey)) {
        return highlights(state, threads(), drafts(), shown())
      }

      if (!transaction.docChanged) {
        return previous
      }

      const decorations = previous.decorations.map(transaction.mapping, transaction.doc)
      return { ...previous, decorations, isStale: true }
    },
  }
}

function placingView(view: EditorView, placed: (state: EditorState) => void) {
  placed(view.state)
  return {
    update: (updated: EditorView, previous: EditorState) => {
      const current = highlightsKey.getState(updated.state)!
      if (current.isStale) {
        redrawThreads(updated)
      } else if (current !== highlightsKey.getState(previous)) {
        placed(updated.state)
      }
    },
  }
}

export const ThreadHighlights = Extension.create<HighlightOptions>({
  name: 'threadHighlights',

  addOptions() {
    return {
      threads: () => [],
      drafts: () => [],
      onPlaced: () => {},
      open: () => null,
      lit: () => null,
      onOpened: () => {},
    }
  },

  addProseMirrorPlugins() {
    const threads = () => this.options.threads()
    const drafts = () => this.options.drafts()
    const shown = () => ({ open: this.options.open(), lit: this.options.lit() })
    const opened = (name: string) => this.options.onOpened(name)
    const placed = (state: EditorState) =>
      this.options.onPlaced(highlightsKey.getState(state)!.places)
    return [
      new Plugin({
        key: highlightsKey,
        state: highlightsState(threads, drafts, shown),
        props: {
          decorations: (state) => highlightsKey.getState(state)?.decorations,
          handleClick: (view, position, event) => {
            const name = threadAt(event.target)
            if (!name || event.shiftKey) {
              return false
            }

            view.dispatch(
              view.state.tr.setSelection(TextSelection.create(view.state.doc, position)),
            )
            opened(name)
            return true
          },
        },
        view: (view) => placingView(view, placed),
      }),
    ]
  },
})

export function redrawThreads(view: EditorView) {
  view.dispatch(view.state.tr.setMeta(highlightsKey, true))
}

export function showThread(view: EditorView, name: string) {
  const spans = [...view.dom.querySelectorAll('[data-thread]')]
  const parts = spans.filter((span) => span.getAttribute('data-thread') === name)
  const [text] = parts
  const frame = text?.closest('#editor-scroll-container')
  if (!text || !frame || parts.some((part) => isInView(part, frame))) {
    return
  }

  text.scrollIntoView({ block: 'center' })
}

function isInView(text: Element, frame: Element) {
  const box = text.getBoundingClientRect()
  const view = frame.getBoundingClientRect()
  return box.bottom > view.top && box.top < view.bottom
}

function threadAt(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return null
  }

  return target.closest('[data-thread]')?.getAttribute('data-thread') ?? null
}

function shownClass(name: string, shown: Shown) {
  if (name === shown.open) {
    return 'is-open'
  }

  if (name === shown.lit) {
    return 'is-lit'
  }

  return ''
}

function highlights(
  state: EditorState,
  threads: readonly DocumentThread[],
  drafts: readonly string[],
  shown: Shown,
): Highlights {
  const places = new Map<string, ThreadPlace>()
  const decorations: Decoration[] = []
  for (const thread of threads) {
    const place = placeThread(state, thread.anchor)
    places.set(thread.name, place)
    if (!thread.resolved && place.kind === 'text') {
      const attributes = { 'data-thread': thread.name, class: shownClass(thread.name, shown) }
      decorations.push(Decoration.inline(place.from, place.to, attributes))
    }
  }

  decorations.push(...draftDecorations(state, drafts))
  return { places, decorations: DecorationSet.create(state.doc, decorations), isStale: false }
}

function draftDecorations(state: EditorState, drafts: readonly string[]) {
  return drafts.flatMap((anchor) => {
    const place = placeThread(state, anchor)
    if (place.kind !== 'text') {
      return []
    }

    return [Decoration.inline(place.from, place.to, { 'data-comment-draft': '' })]
  })
}
