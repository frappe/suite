import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>(['./**/*.vue', './**/*.css'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const KEPT: ReadonlyArray<{ file: string; text: string }> = [
  {
    file: './components/InfiniteCanvas.vue',
    text: "fill='white' fill-opacity='.8' stroke='%23171717'",
  },
]

function markup(file: string, source: string): string {
  const shown = file.endsWith('.vue')
    ? source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
    : source
  return KEPT.filter((kept) => kept.file === file).reduce(
    (text, kept) => text.replace(kept.text, ''),
    shown,
  )
}

const RULES: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  { name: 'hex colour', pattern: /#[0-9a-f]{3,8}\b(?![-\w])/gi },
  { name: 'rgb or hsl colour', pattern: /\b(?:rgba?|hsla?)\(/g },
  { name: 'shadow variable frappe-ui does not define', pattern: /var\(--shadow-/g },
  { name: 'pixel border radius', pattern: /border-radius:\s*[\d.]+px/g },
  { name: 'pixel font size', pattern: /font-size:\s*[\d.]+px/g },
]

describe("Draw's own styles", () => {
  it('take colours, corner radii, font sizes and shadows from the frappe-ui tokens', () => {
    const found = Object.entries(sources).flatMap(([file, source]) => {
      const text = markup(file, source)
      return RULES.flatMap(({ name, pattern }) =>
        [...text.matchAll(pattern)].map((match) => `${file}: ${name} ${match[0]}`),
      )
    })

    expect(found).toEqual([])
  })
})
