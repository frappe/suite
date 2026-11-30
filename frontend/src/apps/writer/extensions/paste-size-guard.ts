import { Extension } from '@tiptap/core'
import type { Fragment, Node, Slice } from '@tiptap/pm/model'
import { Plugin, PluginKey, type PluginSpec, type Transaction } from '@tiptap/pm/state'
import { ReplaceStep, type Step } from '@tiptap/pm/transform'

import { sizeCheck, type Limits } from '@/platform/collab'

import { isReceived } from './received-content-guard'

export interface PasteSizeGuardOptions {
  limits: () => Limits | null
  atLimit: () => boolean
  onTooLarge: () => void
  onNearFull: () => void
}

function contentBytes(content: Fragment) {
  const json = JSON.stringify(content.toJSON() ?? [])
  const bytes = new TextEncoder().encode(json)
  return bytes.byteLength
}

function removesOnly(step: Step, doc: Node) {
  if (!(step instanceof ReplaceStep) || step.from >= step.to) {
    return false
  }

  let hasInline = false
  function noteInline(node: Node) {
    hasInline ||= node.isInline
  }

  step.slice.content.descendants(noteInline)

  const $from = doc.resolve(step.from)
  const $to = doc.resolve(step.to)
  const isEndInText = $to.parent.isTextblock
  const isAcrossBlocks = !$to.sameParent($from)
  const hasTextAfter = $to.parentOffset < $to.parent.content.size
  const isBlockJoin = isEndInText && isAcrossBlocks && hasTextAfter
  return !hasInline && !isBlockJoin
}

function deletesOnly(tr: Transaction) {
  return tr.steps.every((step, i) => removesOnly(step, tr.docs[i]))
}

export interface PasteSizeGuardStorage {
  refuses: (content: Fragment, reportTooLarge?: () => void) => boolean
}

export const PasteSizeGuard = Extension.create<PasteSizeGuardOptions, PasteSizeGuardStorage>({
  name: 'pasteSizeGuard',
  priority: 1000,

  addOptions() {
    return {
      limits: () => null,
      atLimit: () => false,
      onTooLarge: () => {},
      onNearFull: () => {},
    }
  },

  addStorage() {
    const { limits, atLimit, onTooLarge, onNearFull } = this.options
    return {
      refuses: (content: Fragment, reportTooLarge = onTooLarge) => {
        const sizeStatus = sizeCheck(limits(), contentBytes(content))
        if (sizeStatus === 'too_large') {
          reportTooLarge()
        }

        if (sizeStatus === 'near_full' && !atLimit()) {
          onNearFull()
        }

        return sizeStatus === 'too_large'
      },
    }
  },

  addProseMirrorPlugins() {
    const refusesSlice = (slice: Slice) => this.storage.refuses(slice.content)
    const { atLimit } = this.options
    const spec: PluginSpec<unknown> = {
      key: new PluginKey('pasteSizeGuard'),
      filterTransaction: (tr) => {
        if (!tr.docChanged || !atLimit()) {
          return true
        }

        return isReceived(tr) || deletesOnly(tr)
      },
      props: {
        handlePaste: (_view, _event, slice) => refusesSlice(slice),
        handleDrop: (_view, _event, slice, isMoved) => !isMoved && refusesSlice(slice),
      },
    }

    return [new Plugin(spec)]
  },
})
