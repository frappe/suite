import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { build } from 'vite'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const frontendRoot = path.join(appRoot, 'frontend')
const requireFromRoot = createRequire(path.join(appRoot, 'package.json'))
const yjsVersion = requireFromRoot('yjs/package.json').version

const noCanvas = {
  name: 'no-canvas',
  resolveId: (id) => (id === 'canvas' ? '\0no-canvas' : null),
  load: (id) => (id === '\0no-canvas' ? 'module.exports = null' : null),
}

const noMediaUploads = {
  name: 'no-media-uploads',
  enforce: 'pre',
  resolveId: (id) => (/\/mediaUploads$/.test(id) ? '\0no-media-uploads' : null),
  load: (id) => (id === '\0no-media-uploads' ? "export const getAttachmentUrl = () => ''" : null),
}

const jsdomPkg = requireFromRoot.resolve('jsdom/package.json')
const jsdomRoot = path.dirname(jsdomPkg)
const requireFromJsdom = createRequire(jsdomPkg)
const jsdomFiles = [
  {
    file: 'lib/jsdom/living/css/helpers/computed-style.js',
    edits: [
      [
        'fs.readFileSync(\n  path.resolve(__dirname, "../../../browser/default-stylesheet.css"),\n  { encoding: "utf-8" }\n)',
        JSON.stringify(
          fs.readFileSync(path.join(jsdomRoot, 'lib/jsdom/browser/default-stylesheet.css'), 'utf8'),
        ),
      ],
    ],
  },
  {
    file: 'lib/jsdom/living/xhr/XMLHttpRequest-impl.js',
    edits: [
      ['require.resolve("./xhr-sync-worker.js")', 'null'],
      [
        'syncWorker = new Worker(syncWorkerFile);',
        'throw new Error("the converter has no synchronous XMLHttpRequest");',
      ],
    ],
  },
]

const publishedBuilds = [
  {
    name: 'css-tree',
    build: requireFromJsdom.resolve('css-tree'),
    unbundled: path.join(path.dirname(requireFromJsdom.resolve('css-tree/package.json')), 'lib'),
  },
]

const publishedAliases = publishedBuilds.map(({ name, build: target }) => ({
  find: new RegExp(`^${name}$`),
  replacement: target,
}))

const browserExcel = { find: /^exceljs$/, replacement: 'exceljs/dist/exceljs.min.js' }

function jsdomInBundle() {
  const editedFiles = new Set()
  return {
    name: 'jsdom-in-bundle',
    transform(code, id) {
      const unbundled = publishedBuilds.find((entry) => id.startsWith(entry.unbundled + path.sep))
      if (unbundled) {
        this.error(`${unbundled.name} is bundled from ${unbundled.unbundled}, not its CJS build`)
      }

      const target = jsdomFiles.find(({ file }) => id === path.join(jsdomRoot, file))
      if (!target) return null

      let edited = code
      for (const [from, to] of target.edits) {
        if (!edited.includes(from)) {
          this.error(`jsdom's ${target.file} no longer holds ${JSON.stringify(from)}`)
        }
        edited = edited.replace(from, to)
      }

      editedFiles.add(target.file)
      return { code: edited, map: null }
    },
    buildEnd() {
      const missed = jsdomFiles.filter(({ file }) => !editedFiles.has(file))
      if (missed.length) {
        this.error(`jsdom files not bundled: ${missed.map(({ file }) => file).join(', ')}`)
      }
    },
  }
}

function converterVersion(app) {
  return JSON.parse(
    fs.readFileSync(path.join(appRoot, `suite/${app}/content/converter-version.json`), 'utf8'),
  ).version
}

let cachedIroncalcWasm
function ironcalcWasm() {
  cachedIroncalcWasm ??= fs
    .readFileSync(requireFromRoot.resolve('@ironcalc/wasm/wasm_bg.wasm'))
    .toString('base64')
  return cachedIroncalcWasm
}

const APPS = {
  writer: (kind) => ({
    plugins: kind === 'converter' ? [vue(), noCanvas, jsdomInBundle()] : [vue()],
    aliases: kind === 'converter' ? publishedAliases : [],
    dedupe: ['vue', 'yjs', '@tiptap/pm'],
  }),
  sheets: () => ({
    plugins: [],
    aliases: [browserExcel],
    dedupe: ['yjs'],
    define: { __IRONCALC_WASM__: JSON.stringify(ironcalcWasm()) },
    inlineDynamicImports: true,
  }),
  slides: (kind) => ({
    plugins: kind === 'converter' ? [noMediaUploads, noCanvas, jsdomInBundle()] : [noMediaUploads],
    aliases: kind === 'converter' ? publishedAliases : [],
    dedupe: ['vue', 'yjs', '@tiptap/pm'],
  }),
  draw: () => ({
    plugins: [],
    aliases: [],
    dedupe: ['yjs'],
  }),
}

export const contentTargets = Object.keys(APPS).flatMap((app) => [
  { app, kind: 'checker' },
  { app, kind: 'converter' },
])

export async function buildContentBundle(app, kind, overrides = {}) {
  const spec = APPS[app]?.(kind)
  if (!spec) throw new Error(`Unknown content app: ${app}`)

  const output = { format: 'cjs', entryFileNames: `${kind}.cjs` }
  if (spec.inlineDynamicImports) output.codeSplitting = false

  await build({
    root: frontendRoot,
    configFile: false,
    publicDir: false,
    define: {
      __CHECKER_YJS__: JSON.stringify(yjsVersion),
      __CONVERTER_VERSION__: JSON.stringify(converterVersion(app)),
      ...spec.define,
    },
    plugins: spec.plugins,
    resolve: {
      alias: [{ find: '@', replacement: path.join(frontendRoot, 'src') }, ...spec.aliases],
      dedupe: spec.dedupe,
    },
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: path.join(frontendRoot, `src/apps/${app}/collab/${kind}-entry.ts`),
      outDir: overrides.outDir ?? `../suite/${app}/content/dist`,
      emptyOutDir: false,
      minify: false,
      sourcemap: overrides.sourcemap ?? false,
      rollupOptions: { output },
    },
  })
}

export async function buildAllContent(concurrency = 2) {
  const queue = [...contentTargets]
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const { app, kind } = queue.shift()
      await buildContentBundle(app, kind)
    }
  })
  await Promise.all(workers)
}

export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: appRoot, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`${cmd} ${args.join(' ')} exited with ${signal ?? code}`))
    })
  })
}

if (fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const argv = process.argv.slice(2)
  const option = (flag) => {
    const index = argv.indexOf(flag)
    return index === -1 ? undefined : argv[index + 1]
  }
  const app = option('--app')
  const kind = option('--kind')
  const outDir = option('--outDir')
  const sourcemap = argv.includes('--sourcemap')

  try {
    if (app) {
      await buildContentBundle(app, kind ?? 'checker', { outDir, sourcemap })
    } else {
      await buildAllContent()
    }
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
