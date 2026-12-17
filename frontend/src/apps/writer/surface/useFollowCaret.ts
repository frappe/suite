import { onScopeDispose, watch } from 'vue'

import type { RoomPresence } from '@/platform/collab'

export interface FollowCaretOptions {
  follow: () => string | null | undefined
  presence: () => RoomPresence | null | undefined
  scroller: () => Element | null
  unfollow: () => void
  nextFrame?: (run: () => void) => void
}

const OWN_MOVES = ['wheel', 'touchmove', 'pointerdown']

export function useFollowCaret(options: FollowCaretOptions): void {
  const nextFrame = options.nextFrame ?? ((run: () => void) => requestAnimationFrame(run))
  let stopPresence = () => {}

  function showFollowed() {
    const user = options.follow()
    const presence = options.presence()
    const scroller = options.scroller()
    if (!user || !presence || !scroller) return
    const pids = presence.peers.filter((peer) => peer.user === user).map((peer) => peer.pid)
    const caret = pids
      .map((pid) => scroller.querySelector(`[data-peer="${pid}"]`))
      .find((found) => found !== null)
    caret?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  function onOwnMove() {
    if (options.follow()) options.unfollow()
  }

  watch(
    [options.presence, options.follow],
    ([presence, user]) => {
      stopPresence()
      stopPresence = () => {}
      if (!presence || !user) return
      const changed = () => nextFrame(showFollowed)
      const stopPeers = presence.onChange(changed)
      presence.awareness.on('change', changed)
      changed()
      stopPresence = () => {
        stopPeers()
        presence.awareness.off('change', changed)
      }
    },
    { immediate: true },
  )

  watch(
    options.scroller,
    (scroller, previous) => {
      for (const move of OWN_MOVES) {
        previous?.removeEventListener(move, onOwnMove)
        scroller?.addEventListener(move, onOwnMove, { passive: true })
      }
    },
    { immediate: true },
  )

  onScopeDispose(() => {
    stopPresence()
    const scroller = options.scroller()
    for (const move of OWN_MOVES) scroller?.removeEventListener(move, onOwnMove)
  })
}
