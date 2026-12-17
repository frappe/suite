import { computed, nextTick, onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue'

import type { Grid } from '../../canvas/types'
import type { PresentUser } from '../../collab/presence'
import type { Selection } from '../../collab/selection'

export type FollowedPerson = Pick<PresentUser, 'user' | 'pid' | 'sub_sheet' | 'cell' | 'view'>

export interface FollowPersonOptions {
  users: Readonly<Ref<readonly FollowedPerson[]>>
  followers: Readonly<Ref<number>>
  sheetNames: Readonly<Ref<readonly string[]>>
  currentSheet: Readonly<Ref<string>>
  switchSheet: (name: string) => void
  getGrid: () => Pick<Grid, 'reveal' | 'showTopLeft' | 'getTopLeft' | 'onRender'> | null | undefined
  area: () => Element | null | undefined
  shareFollowing: (pid: number | null) => void
  shareView: (view: Selection | null) => void
  viewEveryMs?: number
}

const OWN_MOVES = ['pointerdown', 'wheel', 'touchmove', 'keydown'] as const
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])
const VIEW_EVERY_MS = 100

export function useFollowPerson(options: FollowPersonOptions) {
  const followed = shallowRef<string | null>(null)
  let programmatic: string | null = null
  let listenedOn: Element | null = null

  const target = computed(() =>
    followed.value ? (options.users.value.find((u) => u.user === followed.value) ?? null) : null,
  )

  function follow(user: string) {
    if (followed.value === user) return stop()
    const found = options.users.value.find((u) => u.user === user)
    if (!found) return
    followed.value = user
    options.shareFollowing(found.pid)
    listen()
  }

  function stop() {
    if (followed.value === null) return
    followed.value = null
    programmatic = null
    options.shareFollowing(null)
    unlisten()
  }

  async function show(person: FollowedPerson) {
    const sheet = person.view?.sheet ?? person.sub_sheet
    if (!sheet || !options.sheetNames.value.includes(sheet)) return
    if (sheet !== options.currentSheet.value) {
      programmatic = sheet
      options.switchSheet(sheet)
      await nextTick()
    }
    if (followed.value !== person.user) return
    const grid = options.getGrid()
    if (person.view?.sheet === sheet) grid?.showTopLeft(person.view.row, person.view.col)
    else if (person.cell && person.sub_sheet === sheet)
      grid?.reveal(person.cell.row, person.cell.col)
  }

  watch(
    () => {
      const person = target.value
      return person && JSON.stringify([person.pid, person.sub_sheet, person.cell, person.view])
    },
    (place, was) => {
      const person = target.value
      if (!person) return stop()
      if (was && JSON.parse(was)[0] !== person.pid) options.shareFollowing(person.pid)
      if (place !== was) void show(person)
    },
  )

  watch(options.currentSheet, (sheet) => {
    const isOurs = programmatic === sheet
    programmatic = null
    if (!isOurs) stop()
  })

  function onOwnMove(event: Event) {
    if (event instanceof KeyboardEvent && MODIFIER_KEYS.has(event.key)) return
    stop()
  }

  function listen() {
    const area = options.area()
    if (!area || area === listenedOn) return
    unlisten()
    for (const move of OWN_MOVES)
      area.addEventListener(move, onOwnMove, { capture: true, passive: true })
    listenedOn = area
  }

  function unlisten() {
    for (const move of OWN_MOVES)
      listenedOn?.removeEventListener(move, onOwnMove, { capture: true })
    listenedOn = null
  }

  const viewEveryMs = options.viewEveryMs ?? VIEW_EVERY_MS
  let stopRenders: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let isDirty = false
  let sharedKey: string | null = null

  function sendView() {
    const grid = options.getGrid()
    if (!grid) return
    const sheet = options.currentSheet.value
    const { r, c } = grid.getTopLeft()
    const key = JSON.stringify([sheet, r, c])
    if (key === sharedKey) return
    sharedKey = key
    options.shareView({ sheet, r0: r, c0: c, r1: r, c1: c })
  }

  function queueView() {
    if (timer) {
      isDirty = true
      return
    }
    sendView()
    timer = setTimeout(() => {
      timer = null
      if (isDirty) {
        isDirty = false
        queueView()
      }
    }, viewEveryMs)
  }

  function startSharing() {
    if (stopRenders) return
    const grid = options.getGrid()
    if (!grid) return
    stopRenders = grid.onRender(queueView)
    queueView()
  }

  function stopSharing() {
    stopRenders?.()
    stopRenders = null
    if (timer) clearTimeout(timer)
    timer = null
    isDirty = false
    if (sharedKey === null) return
    sharedKey = null
    options.shareView(null)
  }

  watch(options.followers, (count) => (count > 0 ? startSharing() : stopSharing()), {
    immediate: true,
  })

  onScopeDispose(() => {
    unlisten()
    stopRenders?.()
    if (timer) clearTimeout(timer)
  })

  return { followed: readonly(followed), follow, stop }
}
