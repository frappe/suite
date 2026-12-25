import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

// What decides how everything else is built, installed or run, so that no record of what a test ran tells who needs it.
const everything =
  /^(package\.json|pnpm-|pyproject\.toml|(vite|tailwind|postcss)\.config\.|tsconfig\.json|frontend\/(index\.html|public\/|src\/index\.css)|suite\/(hooks\.py|patches\.txt|modules\.txt)|e2e\/(package\.json|yarn\.lock|shared\/)|e2e\/[^/]+\/(playwright|global-)|\.github\/)/
const code = /\.([cm]?[jt]sx?|vue)$/
const unitTest = /\.test\.[jt]s$|\/__fixtures__\/|^frontend\/src\/test\//

const packages = {
  '@suite/collab-client': 'frontend/packages/collab-client/src/index.ts',
  '@suite/collab-client/test-support': 'frontend/packages/collab-client/src/test-support.ts',
  '@tiptap/y-tiptap': 'frontend/packages/collab-prosemirror/dist/y-tiptap.js',
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '')

const importersOf = (tracked, { tests = false } = {}) => {
  const known = new Set(tracked)
  const importers = new Map()
  const add = (imported, importer) => {
    if (!importers.has(imported)) importers.set(imported, new Set())
    importers.get(imported).add(importer)
  }
  const extensions = ['', '.ts', '.js', '.vue', '.mjs', '/index.ts', '/index.js']
  for (const file of tracked) {
    if (code.test(file) && /^(frontend|e2e)\//.test(file) && (tests || !unitTest.test(file))) {
      for (const [, name] of read(file).replace(/^\s*(import|export) type [^;'"]*['"][^'"]*['"]/gm, '').matchAll(/(?:from|import|import\()\s*['"]([^'"]+)['"]/g)) {
        const base = name.startsWith('@/') ? `frontend/src/${name.slice(2)}` : name.startsWith('.') ? path.posix.join(path.posix.dirname(file), name) : (packages[name] ?? null)
        const found = base && extensions.map((extension) => base.split('?')[0] + extension).find((candidate) => known.has(candidate))
        if (found) add(found, file)
      }
    } else if (/^suite\/.*\.py$/.test(file)) {
      for (const [, relative, names] of read(file).matchAll(/^\s*from\s+(suite[\w.]*)\s+import\s+(\([^)]*\)|.*)/gm)) {
        const base = relative.replaceAll('.', '/')
        for (const candidate of [`${base}.py`, `${base}/__init__.py`]) if (known.has(candidate)) add(candidate, file)
        for (const [name] of names.matchAll(/\w+/g)) if (known.has(`${base}/${name}.py`)) add(`${base}/${name}.py`, file)
      }
      for (const [, name] of read(file).matchAll(/^\s*import\s+(suite[\w.]*)/gm)) {
        const base = name.replaceAll('.', '/')
        if (known.has(`${base}.py`)) add(`${base}.py`, file)
      }
    }
  }
  return importers
}

// Whether a line belongs to code that runs when its file loads. Its effect shows in whoever imports the file.
const runsOnLoad = (file, lines, number) => {
  if (file.endsWith('.vue')) return false
  let at = Math.min(number, lines.length) - 1
  if (!lines[at]?.trim()) return false
  if (file.endsWith('.py')) {
    let indent = lines[at].match(/^\s*/)[0].length
    for (; at >= 0; at--) {
      const line = lines[at]
      const depth = line.match(/^\s*/)[0].length
      if (!line.trim() || depth > indent || (depth === indent && /^\s*[)\]}#]/.test(line))) continue
      if (/^\s*(async\s+)?def\s/.test(line)) return false
      if (/^\s*(@|from\s|import\s|#|""")/.test(line) && depth === 0) return false
      if (depth === 0) return true
      indent = depth - 1
    }
    return true
  }
  while (at > 0 && (!lines[at].trim() || /^[\s)\]}]/.test(lines[at]))) at--
  return !/^(import|\/\/|\/\*|export (type|interface)|type |interface |export \{|(export (default )?)?(async )?function)|=>|function\s*\(/.test(lines[at])
}

const changedLines = (base, file) =>
  [...git('diff', '--no-renames', '-U0', base, '--', file).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, first, count]) =>
    Array.from({ length: Math.max(1, Number(count ?? 1)) }, (_, offset) => Number(first) + offset),
  )

/**
 * The recorded tests that a change can reach: { <suite>: Set of tests, or null for all of them }.
 * `map` is what merge.mjs wrote, `changed` the paths of the change against the commit `base`.
 */
export const affected = ({ map, changed, base }) => {
  const suites = Object.keys(map)
  const all = changed.find((file) => everything.test(file))
  if (all) return { why: `${all} can reach any test`, tests: Object.fromEntries(suites.map((suite) => [suite, null])) }

  const runners = new Map()
  for (const suite of suites) {
    const { files, tests } = map[suite]
    for (const [test, ran] of Object.entries(tests))
      for (const position of ran) {
        const file = files[position]
        if (!runners.has(file)) runners.set(file, new Map(suites.map((name) => [name, new Set()])))
        runners.get(file).get(suite).add(test)
      }
  }
  const tracked = git('ls-files', 'frontend', 'suite', 'e2e').split('\n').filter(Boolean)
  const importers = importersOf(tracked)
  const chosen = Object.fromEntries(suites.map((suite) => [suite, new Set()]))
  const why = []
  const take = (file, reason) => {
    const found = runners.get(file)
    if (!found) return false
    for (const [suite, tests] of found) for (const test of tests) chosen[suite].add(test)
    why.push(`${reason}: ${[...found].filter(([, tests]) => tests.size).map(([suite, tests]) => `${tests.size} ${suite}`).join(', ')}`)
    return true
  }
  const takeImporters = (file) => {
    const visited = new Set([file])
    const queue = [file]
    while (queue.length)
      for (const importer of importers.get(queue.shift()) ?? []) {
        if (visited.has(importer)) continue
        visited.add(importer)
        // A file whose functions no test ran passes on what it imports, as a list of constants does.
        if (!take(importer, `${file} through ${importer}`)) queue.push(importer)
      }
  }
  const reaches = (file, targets) => {
    const visited = new Set([file])
    for (const next of visited) {
      if (targets.has(next)) return next
      for (const importer of importers.get(next) ?? []) visited.add(importer)
    }
    return null
  }
  const entries = new Map(tracked.flatMap((file) => {
    const [, app, name] = file.match(/^frontend\/src\/apps\/(\w+)\/collab\/(checker|converter)-entry\.ts$/) ?? []
    return app ? [[file, `suite/${app}/content/dist/${name}.cjs`]] : []
  }))

  for (const file of changed) {
    if (unitTest.test(file)) continue
    if (/^suite\/.*\/test_\w+\.py$/.test(file)) {
      const module = file.slice(0, -3).replaceAll('/', '.')
      chosen.backend?.add(module)
      if (map.mail && read(file).includes('StalwartIntegrationTestCase')) chosen.mail.add(module)
      continue
    }
    if (file.startsWith('e2e/')) {
      const specs = new Set([file])
      for (const next of specs) for (const importer of importers.get(next) ?? []) specs.add(importer)
      for (const suite of suites)
        for (const test of Object.keys(map[suite].tests)) if ([...specs].some((spec) => test.includes(`${spec.split('/').at(-1)} › `))) chosen[suite].add(test)
      continue
    }
    // The recorders don't see into the realtime server or the noise filter's worklet.
    if (/^(realtime\/|suite\/public\/noise)/.test(file) && !/\.(test\.js|md)$/.test(file)) {
      for (const suite of ['drive', 'meet']) if (map[suite]) for (const test of Object.keys(map[suite].tests)) chosen[suite].add(test)
      why.push(`${file}: all of drive and meet`)
      continue
    }
    const ran = take(file, file)
    if (code.test(file) && file.startsWith('frontend/')) {
      for (const [entry, bundle] of entries) if (reaches(file, new Set([entry]))) take(bundle, `${file} in ${bundle}`)
    }
    if (code.test(file) || file.endsWith('.py')) {
      const lines = read(file).split('\n')
      if (!ran || changedLines(base, file).some((number) => runsOnLoad(file, lines, number))) takeImporters(file)
    } else if (/\.(css|scss|svg|png)$/.test(file)) takeImporters(file)
    else if (/^suite\/.*\/(\w+)\/\1\.json$/.test(file)) {
      take(file.replace(/json$/, 'py'), file)
      const name = read(file) && JSON.parse(read(file)).name
      if (name) for (const user of git('grep', '-lF', '-e', `"${name}"`, '--', ':(glob)suite/**/*.py', ':(exclude,glob)suite/**/test_*').split('\n')) take(user, `${name} in ${user}`)
    }
  }
  return { why: why.join('\n'), tests: chosen }
}

// What decides how unit tests run, or what they read besides modules.
const everyUnit =
  /^(package\.json|pnpm-|[^/]+\.(ts|js|json)$|frontend\/src\/test\/|\.github\/)|^(frontend|suite)\/(?!.*\.(vue|ts|js|mjs|md|py|html)$)(?!.*\/(doctype|workspace|report|locale)\/)/

/** The unit test files whose imports reach a changed file, or null for all of them. */
export const affectedUnits = (changed) => {
  if (changed.some((file) => everyUnit.test(file))) return null
  const importers = importersOf(git('ls-files', 'frontend').split('\n').filter(Boolean), { tests: true })
  const reached = new Set(changed)
  for (const file of reached) for (const importer of importers.get(file) ?? []) reached.add(importer)
  // A test can also read every file in its folder.
  for (const test of git('grep', '-l', 'import.meta.glob', '--', 'frontend/*.test.ts', 'frontend/*.test.js').split('\n').filter(Boolean))
    if (changed.some((file) => file.startsWith(`${path.posix.dirname(test)}/`))) reached.add(test)
  return [...reached].filter((file) => /^frontend\/.*\.test\.[jt]s$/.test(file) && existsSync(file)).sort()
}
