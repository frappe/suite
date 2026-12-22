import { computed, nextTick, onScopeDispose, readonly, shallowRef, watch, type Ref } from 'vue'

import type { Grid } from '../../canvas/types'
import type { PresentUser } from '../../sync/editor/presence'

export type FollowedPerson = Pick<PresentUser, 'user' | 'pid' | 'sub_sheet' | 'cell' | 'view'>

export interface FollowPersonOptions<Person extends FollowedPerson> {
  users: Readonly<Ref<readonly Person[]>>
  sheetNames: Readonly<Ref<readonly string[]>>
  currentSheet: Readonly<Ref<string>>
  switchSheet: (name: string) => void
  getGrid: () => Pick<Grid, 'reveal' | 'showTopLeft' | 'isEditing'> | null | undefined
  area: () => Element | null | undefined
  keeps: string
  shareFollowing: (pid: number | null) => void
  within?: () => Element | null | undefined
}

const GRID_MOVES = ['wheel', 'touchmove'] as const
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])
const BUTTON_KEYS = new Set(['Enter', ' '])
const MENU_ITEM = '[role="menuitem"]'

function isInView(cell: { row: number; col: number }, view: NonNullable<FollowedPerson['view']>) {
  return (
    cell.row >= view.row &&
    cell.row <= view.lastRow &&
    cell.col >= view.col &&
    cell.col <= view.lastCol
  )
}

export function useFollowPerson<Person extends FollowedPerson>(
  options: FollowPersonOptions<Person>,
) {
  const followed = shallowRef<string | null>(null)
  let programmatic: string | null = null
  let listenedOn: Element | null = null

  const person = computed(() =>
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

  async function show(them: Person) {
    const sheet = them.view?.sheet ?? them.sub_sheet
    if (!sheet || !options.sheetNames.value.includes(sheet)) return
    if (options.getGrid()?.isEditing()) return stop()
    if (sheet !== options.currentSheet.value) {
      programmatic = sheet
      options.switchSheet(sheet)
      await nextTick()
      if (programmatic === sheet) programmatic = null
    }
    if (followed.value !== them.user) return
    const grid = options.getGrid()
    const view = them.view?.sheet === sheet ? them.view : null
    if (view) grid?.showTopLeft(view.row, view.col)
    const cell = them.cell && them.sub_sheet === sheet ? them.cell : null
    if (cell && (!view || isInView(cell, view))) grid?.reveal(cell.row, cell.col)
  }

  watch(
    () => {
      const them = person.value
      return them && JSON.stringify([them.sub_sheet, them.cell, them.view])
    },
    (place, was) => {
      const them = person.value
      if (!them) return stop()
      if (place !== was) void show(them)
    },
  )

  watch(
    () => person.value?.pid,
    (pid, was) => {
      if (pid !== undefined && was !== undefined && pid !== was) options.shareFollowing(pid)
    },
  )

  watch(options.currentSheet, (sheet, was) => {
    const isOurs = programmatic === sheet
    programmatic = null
    if (isOurs) return
    const them = person.value
    if (them && !options.sheetNames.value.includes(was)) void show(them)
    else stop()
  })

  function isKept(event: Event) {
    return event.target instanceof Element && !!event.target.closest(options.keeps)
  }

  function isElsewhere(event: Event) {
    const root = options.within?.()
    return !!root && event.target instanceof Node && !root.contains(event.target)
  }

  function onOwnClick(event: Event) {
    if (!isKept(event) && !isElsewhere(event)) stop()
  }

  function onOwnKey(event: KeyboardEvent) {
    if (isKept(event) && event.target instanceof Element && event.target.closest(MENU_ITEM)) return
    const onButton = event.target instanceof Element && event.target.closest('button')
    const pressesButton = onButton && BUTTON_KEYS.has(event.key)
    if (!MODIFIER_KEYS.has(event.key) && !pressesButton && !isElsewhere(event)) stop()
  }

  function listen() {
    const area = options.area()
    if (!area || area === listenedOn) return
    unlisten()
    for (const move of GRID_MOVES)
      area.addEventListener(move, stop, { capture: true, passive: true })
    area.ownerDocument.addEventListener('pointerdown', onOwnClick, { capture: true })
    area.ownerDocument.addEventListener('keydown', onOwnKey, { capture: true })
    listenedOn = area
  }

  function unlisten() {
    for (const move of GRID_MOVES) listenedOn?.removeEventListener(move, stop, { capture: true })
    listenedOn?.ownerDocument.removeEventListener('pointerdown', onOwnClick, { capture: true })
    listenedOn?.ownerDocument.removeEventListener('keydown', onOwnKey, { capture: true })
    listenedOn = null
  }

  onScopeDispose(unlisten)

  return { followed: readonly(followed), person, follow, stop }
}
