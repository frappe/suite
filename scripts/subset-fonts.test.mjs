import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { brotliDecompressSync } from 'node:zlib'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const interFonts = path.join(root, 'frontend/src/platform/fonts')
const frappeUiFonts = path.join(root, 'node_modules/frappe-ui/src/fonts/Inter')
const CMAP = 0
const GLYF_AND_LOCA = [10, 11]
const CUSTOM_TAG = 63

function storedCmap(file) {
  const font = readFileSync(file)
  const tables = font.readUInt16BE(12)
  let at = 48
  const packedLength = () => {
    let length = 0
    let byte
    do {
      byte = font[at++]
      length = length * 128 + (byte & 127)
    } while (byte & 128)
    return length
  }
  let start = 0
  let cmap
  for (let index = 0; index < tables; index++) {
    const flags = font[at++]
    const tag = flags & 63
    if (tag === CUSTOM_TAG) at += 4
    let length = packedLength()
    const isPlain = GLYF_AND_LOCA.includes(tag) ? flags >> 6 === 3 : flags >> 6 === 0
    if (!isPlain) length = packedLength()
    if (tag === CMAP) cmap = [start, start + length]
    start += length
  }
  const data = brotliDecompressSync(font.subarray(at, at + font.readUInt32BE(20)))
  return data.subarray(...cmap)
}

const isCombiningMark = (character) =>
  (character >= 0x300 && character <= 0x36f) || (character >= 0x1dc4 && character <= 0x1dc9)

function charactersIn(file) {
  const cmap = storedCmap(file)
  const found = new Set()
  for (let index = 0; index < cmap.readUInt16BE(2); index++) {
    const table = cmap.subarray(cmap.readUInt32BE(8 + index * 8))
    const format = table.readUInt16BE(0)
    if (format === 12) {
      for (let group = 0; group < table.readUInt32BE(12); group++) {
        const at = 16 + group * 12
        for (let c = table.readUInt32BE(at); c <= table.readUInt32BE(at + 4); c++) found.add(c)
      }
    } else if (format === 4) {
      const size = table.readUInt16BE(6)
      for (let segment = 0; segment < size; segment += 2) {
        const end = table.readUInt16BE(14 + segment)
        const start = table.readUInt16BE(16 + size + segment)
        const delta = table.readUInt16BE(16 + size * 2 + segment)
        const offsetAt = 16 + size * 3 + segment
        const offset = table.readUInt16BE(offsetAt)
        for (let c = start; c <= end && c < 0xffff; c++) {
          const glyph = offset
            ? table.readUInt16BE(offsetAt + offset + (c - start) * 2)
            : (c + delta) & 0xffff
          if (glyph) found.add(c)
        }
      }
    }
  }
  return found
}

function charactersOf(range) {
  const found = new Set()
  for (const [, first, last = first] of range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi))
    for (let c = parseInt(first, 16); c <= parseInt(last, 16); c++) found.add(c)
  return found
}

function rulesIn(css) {
  return css.match(/@font-face\s*\{[^}]*\}/g).map((rule) => {
    const value = (name) => rule.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim()
    return {
      face: `${value('font-family')} ${value('font-style')}`,
      url: rule.match(/url\(['"]?([^'")?]+)/)[1],
      characters: charactersOf(value('unicode-range') ?? 'U+0-10FFFF'),
    }
  })
}

const sheets = [
  [
    'frontend/src/platform/fonts/inter.css',
    'frontend/src/platform/fonts',
    (url) => path.join(interFonts, url),
  ],
  [
    'frontend/src/apps/writer/styles/fontFaces.css',
    'suite/public/drive/fonts',
    (url) => path.join(root, url.replace('/assets/suite/', 'suite/public/')),
  ],
]

for (const [sheet, folder, fileOf] of sheets) {
  test(`${sheet} keeps an accent in the same file as the letter it sits on`, () => {
    const faces = new Map()
    for (const rule of rulesIn(readFileSync(path.join(root, sheet), 'utf8')))
      faces.set(rule.face, [...(faces.get(rule.face) ?? []), rule])
    for (const [face, rules] of faces) {
      const drawnByFace = rules.flatMap(({ url }) => [...charactersIn(fileOf(url))])
      const marks = [...new Set(drawnByFace)].filter(isCombiningMark)
      assert.ok(rules.at(-1).characters.has('A'.codePointAt(0)), `${face} tries Latin first`)
      for (const letter of ['a', 'ɛ', 'ṣ', 'и', 'ѣ', 'α', 'ἀ']) {
        const drawn = rules.find(({ characters }) => characters.has(letter.codePointAt(0)))
        const missing = drawn ? marks.filter((mark) => !drawn.characters.has(mark)) : []
        assert.deepEqual(missing, [], `${face} ${letter}`)
      }
    }
  })

  test(`every font file in ${folder} is one the page can ask for`, () => {
    const rules = rulesIn(readFileSync(path.join(root, sheet), 'utf8'))
    const asked = new Set(rules.map(({ url }) => fileOf(url)))
    const kept = readdirSync(path.join(root, folder), { recursive: true })
      .filter((name) => /\.(?:woff2?|ttf|otf)$/.test(name))
      .filter((name) => !asked.has(path.join(root, folder, name)))
    assert.deepEqual(kept, [])
  })

  test(`${sheet} sends each character to the one file that draws it`, () => {
    const seen = new Map()
    for (const { face, url, characters } of rulesIn(readFileSync(path.join(root, sheet), 'utf8'))) {
      assert.deepEqual(characters, charactersIn(fileOf(url)), url)
      const others = seen.get(face) ?? new Set()
      const repeated = [...characters].filter((c) => others.has(c) && !isCombiningMark(c))
      assert.deepEqual(repeated, [], `${url} repeats characters of ${face}`)
      seen.set(face, new Set([...others, ...characters]))
    }
  })
}

test('the Writer fonts draw every character their full files did', () => {
  const [, [sheet, , fileOf]] = sheets
  const drawn = {}
  for (const { face, url } of rulesIn(readFileSync(path.join(root, sheet), 'utf8'))) {
    const characters = (drawn[face] ??= new Set())
    for (const character of charactersIn(fileOf(url))) characters.add(character)
  }
  const recorded = JSON.parse(
    readFileSync(path.join(root, 'scripts/writer-font-coverage.json'), 'utf8'),
  )
  assert.equal(Object.keys(drawn).length, Object.keys(recorded).length)
  for (const [source, fingerprint] of Object.entries(recorded)) {
    const family = path.dirname(source).replaceAll('_', ' ')
    const face = `'${family}' ${source.includes('Italic') ? 'italic' : 'normal'}`
    const characters = [...drawn[face]].sort((a, b) => a - b).join(',')
    assert.equal(createHash('sha256').update(characters).digest('hex'), fingerprint, face)
  }
})

test("the interface font draws every character frappe-ui's own rules use it for", () => {
  const covered = (css, fileOf) => {
    const faces = {}
    for (const { face, url, characters } of rulesIn(css)) {
      faces[face] ??= new Set()
      for (const character of charactersIn(fileOf(url)))
        if (characters.has(character)) faces[face].add(character)
    }
    return faces
  }
  const read = (folder) => readFileSync(path.join(folder, 'inter.css'), 'utf8')
  const theirs = covered(read(frappeUiFonts), (url) => path.join(frappeUiFonts, url))
  const ours = covered(read(interFonts), (url) => path.join(interFonts, url))

  assert.ok(Object.keys(theirs).length > 0)
  for (const [face, characters] of Object.entries(theirs)) {
    const missing = [...characters].filter((character) => !ours[face]?.has(character))
    assert.deepEqual(missing, [], `${face} misses characters: run scripts/subset-fonts.py inter`)
  }
})

test('frappe-ui still asks for its fonts by the path vite.config.ts replaces', () => {
  const styles = readFileSync(path.join(root, 'node_modules/frappe-ui/src/style.css'), 'utf8')
  const config = readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
  const [, asked] = styles.match(/@import ['"]([^'"]*inter\.css)['"]/i) ?? []
  assert.ok(asked)
  assert.ok(config.includes(`find: '${asked}'`))
})
