import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, shallowRef } from 'vue'
import { Awareness } from 'y-protocols/awareness'
import { Doc } from 'yjs'

import type { Peer, RoomPresence } from '@/platform/collab'

import { useFollowCaret } from './useFollowCaret'

function presenceWith(peers: Peer[]): RoomPresence {
  return {
    awareness: new Awareness(new Doc()),
    peers,
    ownPid: 1,
    ownArrival: 1,
    onChange: () => () => {},
  }
}

function caretOf(pid: number) {
  const caret = document.createElement('span')
  caret.dataset.peer = String(pid)
  caret.scrollIntoView = vi.fn()
  return caret
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('following someone through a document', () => {
  it('keeps their caret in view, not anyone else’s, until this person scrolls', () => {
    const scroller = document.createElement('div')
    const theirs = caretOf(2)
    const others = caretOf(3)
    scroller.append(others, theirs)
    document.body.append(scroller)
    const presence = presenceWith([
      { pid: 3, user: 'kiran@example.com', arrival: 3, idleSince: null },
      { pid: 2, user: 'ana@example.com', arrival: 2, idleSince: null },
    ])
    const follow = ref<string | null>('ana@example.com')
    const unfollow = vi.fn(() => (follow.value = null))
    effectScope().run(() =>
      useFollowCaret({
        follow: () => follow.value,
        presence: () => shallowRef(presence).value,
        scroller: () => scroller,
        unfollow,
        nextFrame: (run) => run(),
      }),
    )

    presence.awareness.emit('change', [{ added: [2], updated: [], removed: [] }, 'remote'])

    expect(theirs.scrollIntoView).toHaveBeenCalled()
    expect(others.scrollIntoView).not.toHaveBeenCalled()

    scroller.dispatchEvent(new Event('wheel'))
    expect(unfollow).toHaveBeenCalledOnce()
  })
})
