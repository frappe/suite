import { ref } from 'vue'

const NAVIGATION_KEYS = ['arrowup', 'arrowdown', 'j', 'k']

export const isNavigationKey = (key: string) => NAVIGATION_KEYS.includes(key)

export const navigationOffset = (key: string) => (['arrowup', 'k'].includes(key) ? -1 : 1)

export const stepFromKey = <T extends { key: string }>(
  rows: T[],
  currentKey: string | undefined,
  offset: number,
): T | undefined => {
  const index = rows.findIndex((row) => row.key === currentKey)
  return index === -1 ? rows[0] : rows[index + offset]
}

export const hasCursor = <T extends { key: string }>(rows: T[], currentKey: string | undefined) =>
  rows.some((row) => row.key === currentKey)

export const neighbourAfterRemoval = <T>(
  items: T[],
  index: number,
  survives: (item: T) => boolean,
): T | undefined => {
  for (let i = index + 1; i < items.length; i++) if (survives(items[i])) return items[i]
  for (let i = Math.min(index, items.length) - 1; i >= 0; i--)
    if (survives(items[i])) return items[i]
  return undefined
}

const G_PREFIX_WINDOW_MS = 750

export const useGPrefix = () => {
  const armed = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  const disarm = () => {
    clearTimeout(timer)
    armed.value = false
  }

  const press = (shiftKey: boolean): 'first' | 'last' | 'armed' => {
    if (shiftKey) {
      disarm()
      return 'last'
    }
    if (armed.value) {
      disarm()
      return 'first'
    }
    clearTimeout(timer)
    armed.value = true
    timer = setTimeout(() => (armed.value = false), G_PREFIX_WINDOW_MS)
    return 'armed'
  }

  return { armed, press, disarm }
}
