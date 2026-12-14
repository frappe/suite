export function createPressFeedback() {
  let touch: {
    x: number
    y: number
    mark: () => () => void
    unmark?: () => void
    wait: ReturnType<typeof setTimeout>
  } | null = null

  const show = () => touch && (touch.unmark ??= touch.mark())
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
  const lift = () => {
    if (!touch || touch.unmark) return release()
    const unmark = show()
    clearTimeout(touch.wait)
    touch = null
    setTimeout(() => unmark?.(), SHOW_AFTER_MS)
  }
  return { press, move, lift, release }
}

function markFor(target: EventTarget | null, y: number) {
  if (!(target instanceof Element)) return null
  const own = target.closest('button, .cursor-pointer')
  const row = target.closest<HTMLElement>(HOUR_ROW)
  const cell = row ?? target.closest<HTMLElement>(DAY_CELL)
  if (!cell || (own && cell.contains(own))) return null
  return row ? () => markHour(row, y) : () => markDay(cell)
}

const HOUR_ROW = '[data-time-attr]'
const DAY_CELL = '[data-week-row] > div, [data-date-attr]:not([data-time-grid])'
const SLOP = 8
const SHOW_AFTER_MS = 100
const FADE_MS = 200
const DAY_MINUTES = 24 * 60
const EVENT_MINUTES = 60

function markDay(cell: HTMLElement) {
  const host = cell.offsetParent ?? cell.parentElement
  if (!(host instanceof HTMLElement)) return () => {}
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
  return outline(grid, 'prepend', {
    left: '0px',
    right: '0px',
    top: `${(start / 60) * height}px`,
    height: `${((end - start) / 60) * height}px`,
  })
}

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

function slotStart(hour: number, fraction: number) {
  const minutes = fraction < 0.25 ? 0 : fraction < 0.75 ? 30 : 60
  return Math.min(Math.max(hour * 60 + minutes - 30, 0), DAY_MINUTES - 30)
}
