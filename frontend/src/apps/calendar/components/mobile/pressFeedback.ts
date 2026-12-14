/**
 * Touch feedback for the phone calendar's empty space: an outline of what a tap
 * there would make. It waits a moment before showing, as native lists do, so a
 * finger that sets off on a scroll or a swipe shows nothing; a tap quicker than
 * that still flashes it as the finger lifts. An event or a day's number is its
 * own tap, so a touch on one shows nothing here.
 *
 * The same rounded outline marks both: a day (a month's, or an all-day cell), and in an hour grid the
 * hour the new event would take, which is centred on the finger and so can span
 * two rows.
 */
export function createPressFeedback() {
  let touch: {
    x: number
    y: number
    mark: () => () => void
    unmark?: () => void
    wait: ReturnType<typeof setTimeout>
  } | null = null

  const show = () => touch && (touch.unmark ??= touch.mark())
  /** Drops the outline: the touch moved off, or ended some other way than a tap. */
  const release = () => {
    if (touch) clearTimeout(touch.wait)
    touch?.unmark?.()
    touch = null
  }
  const press = (target: EventTarget | null, at: Touch) => {
    release()
    const mark = markFor(target, at.clientY)
    if (mark)
      touch = {
        x: at.screenX,
        y: at.screenY,
        mark,
        wait: setTimeout(() => void show(), SHOW_AFTER_MS),
      }
  }
  const move = (at: Touch) => {
    if (touch && Math.hypot(at.screenX - touch.x, at.screenY - touch.y) > SLOP) release()
  }
  /** The finger lifted where it landed: a tap, so the outline shows, if only briefly. */
  const lift = () => {
    if (!touch || touch.unmark) return release()
    const unmark = show()
    clearTimeout(touch.wait)
    touch = null
    setTimeout(() => unmark?.(), SHOW_AFTER_MS)
  }
  return { press, move, lift, release }
}

/** What would mark the slot under `target`, or nothing if it is not empty space. */
function markFor(target: EventTarget | null, y: number) {
  if (!(target instanceof Element)) return null
  const own = target.closest('button, .cursor-pointer')
  const row = target.closest<HTMLElement>(HOUR_ROW)
  const cell = row ?? target.closest<HTMLElement>(DAY_CELL)
  if (!cell || (own && cell.contains(own))) return null
  return row ? () => markHour(row, y) : () => markDay(cell)
}

const HOUR_ROW = '[data-time-attr]'
// A month's day, a week's all-day cell, or the day view's all-day lane.
const DAY_CELL = '[data-week-row] > div, [data-date-attr]:not([data-time-grid])'
const SLOP = 8
const SHOW_AFTER_MS = 100
const FADE_MS = 200
const DAY_MINUTES = 24 * 60
const EVENT_MINUTES = 60

function markDay(cell: HTMLElement) {
  // A browser always has an offsetParent here; the parent is for jsdom, which has no layout.
  const host = cell.offsetParent ?? cell.parentElement
  if (!(host instanceof HTMLElement)) return () => {}
  // Last in its row: TimeOffGround finds a month's day by its place among the cells.
  // Inside the cell's lines, so the outline is the cell's rounded inside.
  return outline(host, 'append', {
    left: `${cell.offsetLeft + cell.clientLeft}px`,
    top: `${cell.offsetTop + cell.clientTop}px`,
    width: `${cell.clientWidth}px`,
    height: `${cell.clientHeight}px`,
  })
}

function markHour(row: HTMLElement, y: number) {
  const grid = row.parentElement
  if (!grid) return () => {}
  const rows = [...grid.querySelectorAll<HTMLElement>(`:scope > ${HOUR_ROW}`)]
  const { top, height } = row.getBoundingClientRect()
  const start = slotStart(rows.indexOf(row), (y - top) / height)
  const end = Math.min(start + EVENT_MINUTES, DAY_MINUTES)
  // First in the grid, so the events drawn after it stay on top.
  return outline(grid, 'prepend', {
    left: '0px',
    right: '0px',
    top: `${(start / 60) * height}px`,
    height: `${((end - start) / 60) * height}px`,
  })
}

/** Lays the box over `place` in `container`, which is positioned; the ring is CSS. */
function outline(
  container: HTMLElement,
  put: 'append' | 'prepend',
  place: Partial<Record<'left' | 'right' | 'top' | 'width' | 'height', string>>,
) {
  const box = document.createElement('div')
  box.dataset.pressBand = ''
  Object.assign(box.style, place)
  container[put](box)
  return () => {
    box.dataset.released = ''
    setTimeout(() => box.remove(), FADE_MS)
  }
}

/**
 * The minute frappe-ui starts a new event at for a tap `fraction` of the way
 * down hour `hour`: snapped to the half hour, then half an hour back, so the
 * hour is centred on the finger. Mirrors its `useHourGrid` `slotTime`.
 */
function slotStart(hour: number, fraction: number) {
  const minutes = fraction < 0.25 ? 0 : fraction < 0.75 ? 30 : 60
  return Math.min(Math.max(hour * 60 + minutes - 30, 0), DAY_MINUTES - 30)
}
