import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = import.meta.dirname
const repo = path.resolve(root, '../../../..')
const SCALE = path.join(root, 'layers.css')
const PANEL = path.join(root, 'components/SheetEditor/FloatingPanel.vue')

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : sourceFiles(p)
    if (/\.(test|spec)\.ts$/.test(e.name)) return []
    return /\.(vue|css|ts)$/.test(e.name) ? [p] : []
  })
}

function styleOf(file: string, src: string): string {
  if (!file.endsWith('.vue')) return src
  return [...src.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)]
    .map((m) => (/\bsrc="/.test(m[1]) ? '' : m[2]))
    .join('\n')
}

function rawLayers(file: string): string[] {
  const src = fs.readFileSync(file, 'utf8')
  const found: string[] = []
  for (const m of src.matchAll(/z-index\s*:\s*-?\d+/g)) found.push(m[0])
  for (const m of src.matchAll(/zIndex\s*=\s*['"`]?-?\d+/g)) found.push(m[0])
  if (file.endsWith('.vue')) {
    const lists = [...src.matchAll(/\bclass="([^"]*)"|@apply ([^;]*);/g)].map((m) => m[1] ?? m[2])
    for (const l of lists)
      for (const c of l.split(/\s+/)) if (/^-?z-(\d+|\[[^\]]+\])$/.test(c)) found.push(c)
  }
  return found
}

function scale(): Record<string, number> {
  const css = fs.readFileSync(SCALE, 'utf8')
  return Object.fromEntries(
    [...css.matchAll(/--(sn-z-[a-z-]+)\s*:\s*(-?\d+)\s*;/g)].map((m) => [m[1], Number(m[2])]),
  )
}

describe('Sheets stacking comes from one named scale', () => {
  it('no Sheets file sets a raw z-index number outside layers.css', () => {
    const offenders: Record<string, string[]> = {}
    for (const file of sourceFiles(root)) {
      if (file === SCALE) continue
      const found = rawLayers(file)
      if (found.length) offenders[path.relative(root, file)] = found
    }
    expect(offenders).toEqual({})
  })

  it('every layer a Sheets file names is defined in the scale', () => {
    const defined = new Set(Object.keys(scale()))
    const unknown: string[] = []
    for (const file of sourceFiles(root)) {
      for (const m of fs.readFileSync(file, 'utf8').matchAll(/var\(--(sn-z-[a-z-]+)\)/g))
        if (!defined.has(m[1])) unknown.push(`${path.relative(root, file)}: ${m[1]}`)
    }
    expect(unknown).toEqual([])
  })

  it('keeps grid < overlays < panels < frappe-ui dialogs < menus', () => {
    const z = scale()
    const dialog = /\bz-(\d+)\b/.exec(
      fs.readFileSync(
        path.join(repo, 'node_modules/frappe-ui/src/components/Dialog/Dialog.vue'),
        'utf8',
      ),
    )
    const menu = /menu-content z-\[(\d+)\]/.exec(
      fs.readFileSync(
        path.join(repo, 'node_modules/frappe-ui/src/components/Menu/utils.ts'),
        'utf8',
      ),
    )
    const order = [
      z['sn-z-behind'],
      z['sn-z-raised'],
      z['sn-z-grid-status'],
      z['sn-z-grid-editor'],
      z['sn-z-grid-highlight'],
      z['sn-z-grid-scrollbar'],
      z['sn-z-grid-button'],
      z['sn-z-grid-charts'],
      z['sn-z-grid-follow'],
      z['sn-z-overlay'],
      z['sn-z-overlay-card'],
      z['sn-z-overlay-list'],
      z['sn-z-panel'],
      Number(dialog?.[1]),
      z['sn-z-menu'],
    ]
    expect(order.every((v, i) => Number.isFinite(v) && (i === 0 || v > order[i - 1]))).toBe(true)
    expect(z['sn-z-menu']).toBe(Number(menu?.[1]))
    expect(z['sn-z-topbar']).toBeLessThan(z['sn-z-panel'])
  })

  it('no position: fixed rule outside FloatingPanel draws its own card chrome', () => {
    const offenders: Record<string, string[]> = {}
    for (const file of sourceFiles(root)) {
      if (!file.endsWith('.vue') || file === PANEL) continue
      const css = styleOf(file, fs.readFileSync(file, 'utf8'))
      const found = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector, body]) =>
        /position\s*:\s*fixed/.test(body) &&
        /background|border|box-shadow|@apply[^;]*\b(shadow|rounded)/.test(body)
          ? [selector.trim()]
          : [],
      )
      if (found.length) offenders[path.relative(root, file)] = found
    }
    expect(offenders).toEqual({})
  })

  it('Slicer, Find, Ask bar, Notes, link card and filter panel render on FloatingPanel', () => {
    const panels = [
      'SlicerPanel',
      'FindReplace',
      'AskBar',
      'NotesPanel',
      'LinkPreviewCard',
      'FilterPanel',
    ]
    const missing = panels.filter((name) => {
      const src = fs.readFileSync(path.join(root, `components/SheetEditor/${name}.vue`), 'utf8')
      return !/<template>\s*<FloatingPanel\b/.test(src)
    })
    expect(missing).toEqual([])
  })
})
