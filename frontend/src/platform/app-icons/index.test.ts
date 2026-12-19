import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { colors } from 'frappe-ui/tailwind/tokens'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import { withOverride } from '@/platform/theme'

import { APP_ICON_NAMES, appIconSvg, ESPRESSO, ESPRESSO_DARK, type IconTheme } from './glyphs'
import { appFaviconHref, AppIcon, type AppIconName } from './index'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.()
})

function render(name: AppIconName, theme?: IconTheme) {
  const Host = defineComponent({ setup: () => () => h(AppIcon, { name, theme }) })
  const root = document.createElement('div')
  const app = createApp(Host)
  app.mount(root)
  cleanups.push(() => app.unmount())
  const paints = [...root.querySelectorAll('svg > *')].flatMap((element) =>
    ['fill', 'stroke'].map((attribute) => element.getAttribute(attribute) ?? 'none'),
  )
  return new Set(paints.filter((paint) => paint !== 'none'))
}

describe('content app icons', () => {
  it('draw each app in its own single Espresso hue, with no black', () => {
    const blue = colors.light.blue
    expect(render('writer')).toEqual(new Set([blue[100], blue[200], blue[500], blue[800]]))
    const green = colors.light.green
    expect(render('sheets')).toEqual(new Set([green[100], green[200], green[800]]))
    for (const name of APP_ICON_NAMES) {
      expect(render(name)).not.toContain('currentColor')
    }
  })

  it('uses dark colors for a dark surface or a dark Suite theme', () => {
    const blue = colors.dark.blue
    const dark = new Set([blue[900], blue[800], blue[500], blue[200]])
    expect(render('writer', 'dark')).toEqual(dark)
    cleanups.push(withOverride('dark'))
    expect(render('writer')).toEqual(dark)
  })

  it('use the Espresso tokens for every hue in both themes', () => {
    const steps = (palette: Record<string, Record<number, string>>, wanted: number[]) =>
      Object.fromEntries(
        Object.entries(palette)
          .filter(([hue]) => hue in ESPRESSO)
          .map(([hue, ramp]) => [
            hue,
            Object.fromEntries(wanted.map((step) => [step, ramp[step]])),
          ]),
      )
    expect(ESPRESSO).toEqual(steps(colors.light, [100, 200, 500, 800]))
    expect(ESPRESSO_DARK).toEqual(steps(colors.dark, [200, 500, 800, 900]))
  })

  it("give the browser tab a favicon that follows the system theme, not Suite's", () => {
    cleanups.push(withOverride('dark'))
    const svg = decodeURIComponent(appFaviconHref('writer').replace('data:image/svg+xml,', ''))
    const [, rules = ''] = svg.match(/@media \(prefers-color-scheme: dark\)\{(.*?\})\}/) ?? []
    const light = colors.light.blue
    const dark = colors.dark.blue
    expect(rules).toContain(`fill:${dark[900]}`)
    expect(rules).toContain(`fill:${dark[800]}`)
    expect(rules).toContain(`stroke:${dark[200]}`)
    const outside = svg.replace(/<style>.*<\/style>/, '')
    expect(outside).toContain(`fill="${light[100]}"`)
    expect(outside).toContain(`stroke="${light[800]}"`)
    expect(outside).not.toContain(dark[900])
  })

  it.each(APP_ICON_NAMES)('keep svg/%s.svg in step with the glyph', async (name) => {
    await expect(`${appIconSvg(name)}\n`).toMatchFileSnapshot(`./svg/${name}.svg`)
  })

  it.each(APP_ICON_NAMES)('keep svg/%s-dark.svg in step with the glyph', async (name) => {
    await expect(`${appIconSvg(name, { theme: 'dark' })}\n`).toMatchFileSnapshot(
      `./svg/${name}-dark.svg`,
    )
  })

  it('keep every Suite logo copy in step with public/logo.svg', () => {
    const paths = (svg = '') =>
      [...svg.matchAll(/<path\s+d="([^"]+)"\s+fill="([^"]+)"/g)].map((match) => match.slice(1))
    const html = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8')
    const boot = html.match(/<svg\s+class="suite-boot-suite"[\s\S]*?<\/svg>/)?.[0]
    const logo = readFileSync(resolve(__dirname, '../../../public/logo.svg'), 'utf8')
    const brand = readFileSync(resolve(__dirname, '../brand/suite.svg'), 'utf8')
    const mark = readFileSync(resolve(__dirname, '../../shell/SuiteMark.vue'), 'utf8')
    const markGlyph = mark.match(/<path\s+fill="#fff"\s+d="([^"]+)"/)?.[1]
    const logoPaths = paths(logo)
    expect(logoPaths).toHaveLength(2)
    expect(paths(boot)).toEqual(logoPaths)
    expect(paths(brand)).toEqual(logoPaths)
    expect(markGlyph).toBe(logoPaths[1]?.[0])
  })
})
