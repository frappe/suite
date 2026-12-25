import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import postcss from 'postcss'
import { build } from 'vite'

import compactIcons from './postcss-compact-icons.mjs'
import { appSideEffects } from './vite-app-side-effects.mjs'
import { gzippedAsset } from './vite-gzipped-asset.mjs'

const mask = (name, d) => {
  const svg = `<!-- ${name} --><svg class="lucide" viewBox="0 0 24 24" stroke="#000"><path d="${d}" /></svg>`
  const url = `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`
  return `.lucide-${name}:where(:not(svg)) { display: inline-block; -webkit-mask-image: ${url}; mask-image: ${url}; width: 1em }`
}

test('an icon keeps its drawing and sizing in one copy, in the same place in the cascade', async () => {
  const css = `.before { width: 2em }\n${mask('inbox', 'M1 1')}\n${mask('star', 'M2 2')}\n.after { width: 3em }`

  const { root } = await postcss([compactIcons()]).process(css, { from: undefined })

  const rules = root.nodes.map((rule) => rule.selector)
  assert.equal(rules.at(0), '.before')
  assert.equal(rules.at(-1), '.after')
  for (const [name, d] of [
    ['inbox', 'M1 1'],
    ['star', 'M2 2'],
  ]) {
    const declared = root.nodes
      .filter((rule) => rule.selectors.includes(`.lucide-${name}:where(:not(svg))`))
      .flatMap((rule) => rule.nodes)
    const values = Object.fromEntries(declared.map(({ prop, value }) => [prop, value]))
    assert.equal(values.display, 'inline-block')
    assert.equal(values.width, '1em')
    const images = declared.filter(({ prop }) => prop.endsWith('mask-image'))
    assert.equal(images.length, 1)
    const drawing = decodeURIComponent(images[0].value)
    assert.ok(drawing.includes(`<path d='${d}'/>`))
    assert.ok(drawing.includes("stroke='#000'"))
  }
})

async function bundle(t, files, plugins) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-build-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    fs.writeFileSync(path.join(root, name), content)
  }
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: plugins(root),
    build: {
      write: false,
      minify: false,
      assetsInlineLimit: 0,
      rollupOptions: { input: path.join(root, 'main.ts') },
    },
  })
  return result.output
}

test('a page that uses one name of an index does not load the rest of it', async (t) => {
  const output = await bundle(
    t,
    {
      'main.ts': `import { small } from './index'\nconsole.log(small)`,
      'index.ts': `export { small } from './small'\nexport { large } from './large'`,
      'small.ts': `export const small = 'small part'`,
      'large.ts': `const cache = new Map([['large part', 1]])\ncache.set('more', 2)\nexport const large = cache`,
    },
    (root) => [appSideEffects(root)],
  )

  const code = output.map((chunk) => chunk.code ?? '').join('')
  assert.ok(code.includes('small part'))
  assert.ok(!code.includes('large part'))
})

test('a module listed for its effect and a style asked for with a query stay in the build', async (t) => {
  const output = await bundle(
    t,
    {
      'main.ts': `import './start'\nimport './look.css?kind=page'`,
      'start.ts': `window.started = 'listed effect'`,
      'look.css': `.look { color: rgb(1, 2, 3) }`,
    },
    (root) => [appSideEffects(root)],
  )

  const built = output.map((file) => file.code ?? String(file.source)).join('')
  assert.ok(built.includes('listed effect'))
  assert.ok(built.includes('.look'))
})

test('the build refuses to drop a module imported only for its effect', async (t) => {
  for (const statement of [
    `import './install'`,
    `await import('./install')`,
    `void import('./install')`,
    `await import(\n  './install'\n)`,
  ]) {
    const files = { 'main.ts': statement, 'install.ts': `window.installed = true` }
    await assert.rejects(
      bundle(t, files, (root) => [appSideEffects(root)]),
      /\.\/install is imported only for its effect/,
    )
  }
})

test('an unused module is dropped when the source folder is a Windows path', () => {
  const { moduleSideEffects } =
    appSideEffects('C:\\suite\\src').config().build.rollupOptions.treeshake
  assert.equal(moduleSideEffects('C:/suite/src/unused.ts'), false)
  assert.equal(moduleSideEffects('C:/suite/src/main.ts'), undefined)
})

test('a gzipped asset unpacks to the original bytes', async (t) => {
  const engine = 'wasm '.repeat(2000)
  const output = await bundle(
    t,
    {
      'main.ts': `import url from './engine.wasm?gzipped-url'\nconsole.log(url)`,
      'engine.wasm': engine,
    },
    () => [gzippedAsset()],
  )

  const asset = output.find((file) => file.type === 'asset')
  assert.ok(asset.fileName.endsWith('.bin'))
  assert.equal(gunzipSync(asset.source).toString(), engine)
  assert.ok(output.some((chunk) => chunk.code?.includes(asset.fileName)))
})
