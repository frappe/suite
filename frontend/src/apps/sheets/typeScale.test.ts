import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = import.meta.dirname

function vueFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : vueFiles(p)
    return e.name.endsWith('.vue') ? [p] : []
  })
}

function styleBlocks(file: string, src: string) {
  return [...src.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)].map((m) => {
    const linked = /\bsrc="([^"]+)"/.exec(m[1])
    return linked ? fs.readFileSync(path.resolve(path.dirname(file), linked[1]), 'utf8') : m[2]
  })
}

function declarations(css: string) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/[;{}]/)
    .map((d) => d.trim())
    .filter(Boolean)
}

const tokenOnlyShadow = (value: string) =>
  value === 'none' ||
  value === 'none !important' ||
  (!/rgba?\(|hsla?\(|#[0-9a-f]{3}/i.test(value) && value.includes('var(--'))

function typedSizes(file: string) {
  const src = fs.readFileSync(file, 'utf8')
  const found: string[] = []
  for (const css of styleBlocks(file, src)) {
    for (const d of declarations(css)) {
      const m = /^([a-z-]+)\s*:\s*([\s\S]*)$/.exec(d)
      if (!m) continue
      const [, prop, value] = m
      if (prop === 'font-size' && value !== '0') found.push(d)
      else if (prop === 'font' && /\d(px|rem|em)/.test(value)) found.push(d)
      else if (/^border(-[a-z]+)*-radius$/.test(prop)) found.push(d)
      else if (prop === 'box-shadow' && !tokenOnlyShadow(value.replace(/\s+/g, ' ').trim()))
        found.push(d)
    }
  }
  for (const m of src.matchAll(/\b(?:text|rounded(?:-[a-z]{1,2})?|shadow)-\[\d[^\]]*\]/g))
    found.push(m[0])
  return found
}

describe('Sheets sizes come from the frappe-ui scale', () => {
  it('no .vue file types its own font size, radius or shadow', () => {
    const offenders: Record<string, string[]> = {}
    for (const file of vueFiles(root)) {
      const found = typedSizes(file)
      if (found.length) offenders[path.relative(root, file)] = found
    }
    expect(offenders).toEqual({})
  })

  it('uses no radius name frappe-ui 1.3 removed (they emit no CSS)', () => {
    const removed = /^rounded(?:-[trblse]{1,2})?(?:-(?:sm|md|lg|xl|2xl|3xl))?$/
    const offenders: Record<string, string[]> = {}
    for (const file of vueFiles(root)) {
      const src = fs.readFileSync(file, 'utf8')
      const lists = [...src.matchAll(/\bclass="([^"]*)"|@apply ([^;]*);/g)].map((m) => m[1] ?? m[2])
      const found = lists.flatMap((l) =>
        l.split(/\s+/).flatMap((c) => {
          const name = c.replace(/^.*:/, '')
          return removed.test(name) ? [name] : []
        }),
      )
      if (found.length) offenders[path.relative(root, file)] = found
    }
    expect(offenders).toEqual({})
  })

  it('keeps the letter spacing of text-2xs on the status-bar stats', () => {
    const src = fs.readFileSync(path.join(root, 'components/SheetEditor/SheetTabsBar.vue'), 'utf8')
    const rule = /\n\.sn-stats \{([^}]*)\}/.exec(src)?.[1]
    expect(rule).toContain('@apply text-2xs')
    expect(rule).not.toContain('letter-spacing')
  })
})
