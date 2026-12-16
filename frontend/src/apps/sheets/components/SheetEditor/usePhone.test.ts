import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, type Ref } from 'vue'

import { usePhone } from './usePhone'

type Screen = {
  width: number
  height: number
  pointer: 'fine' | 'coarse'
  hover: 'hover' | 'none'
}

function holds(feature: string, screen: Screen) {
  const [name, value] = feature.split(':').map((part) => part.trim())
  if (name === 'pointer') return screen.pointer === value
  if (name === 'hover') return screen.hover === value
  const px = Number.parseFloat(value)
  if (name === 'max-width') return screen.width <= px
  if (name === 'max-height') return screen.height <= px
  throw new Error(`unexpected media feature ${feature}`)
}

function matches(query: string, screen: Screen) {
  return query
    .split(',')
    .some((part) =>
      [...part.matchAll(/\(([^)]+)\)/g)].every(([, feature]) => holds(feature, screen)),
    )
}

function phoneOn(screen: Screen) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches(query, screen),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
  let phone: Ref<boolean> | undefined
  const app = createApp(
    defineComponent({
      setup() {
        phone = usePhone()
        return () => h('div')
      },
    }),
  )
  app.mount(document.createElement('div'))
  const seen = phone!.value
  app.unmount()
  return seen
}

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['a phone held upright', { width: 390, height: 844, pointer: 'coarse', hover: 'none' }, true],
  ['a phone turned sideways', { width: 844, height: 390, pointer: 'coarse', hover: 'none' }, true],
  [
    'a small phone turned sideways',
    { width: 667, height: 375, pointer: 'coarse', hover: 'none' },
    true,
  ],
  [
    'a desktop window 700 px wide',
    { width: 700, height: 900, pointer: 'fine', hover: 'hover' },
    false,
  ],
  [
    'a desktop window 500 px wide',
    { width: 500, height: 900, pointer: 'fine', hover: 'hover' },
    false,
  ],
  [
    'a desktop with DevTools docked',
    { width: 681, height: 760, pointer: 'fine', hover: 'hover' },
    false,
  ],
  [
    'a touch laptop window 600 px wide',
    { width: 600, height: 800, pointer: 'fine', hover: 'hover' },
    false,
  ],
  ['a laptop', { width: 1280, height: 800, pointer: 'fine', hover: 'hover' }, false],
  ['a short laptop window', { width: 1280, height: 420, pointer: 'fine', hover: 'hover' }, false],
  ['an iPad held upright', { width: 768, height: 1024, pointer: 'coarse', hover: 'none' }, false],
  [
    'an iPad turned sideways',
    { width: 1024, height: 768, pointer: 'coarse', hover: 'none' },
    false,
  ],
  [
    'a small tablet turned sideways',
    { width: 960, height: 600, pointer: 'coarse', hover: 'none' },
    false,
  ],
] as const)('treats %s as a phone: %s', (_name, screen, phone) => {
  expect(phoneOn(screen)).toBe(phone)
})
