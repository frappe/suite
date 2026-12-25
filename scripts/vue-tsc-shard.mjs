// vue-tsc-shard.mjs <tsconfig> <number>/<count> [changed files]: print what vue-tsc finds in that share of the program's
// files, or of those that a change to the listed files can affect.
// Building the program takes a quarter of vue-tsc's time, and every share repeats it; checking takes the rest, and splits.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const fromVueTsc = createRequire(require.resolve('vue-tsc/package.json'))
const ts = require('typescript')
const core = fromVueTsc('@vue/language-core')
const { proxyCreateProgram } = fromVueTsc('@volar/typescript')

const [config, share, changes] = process.argv.slice(2)
const [number, count] = share.split('/').map(Number)
const file = path.resolve(config).replaceAll('\\', '/')
const { vueOptions } = core.createParsedCommandLine(ts, ts.sys, file)
const extensions = core.getAllExtensions(vueOptions)
const parsed = ts.getParsedCommandLineOfConfigFile(
  file,
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (found) => {
      throw new Error(ts.flattenDiagnosticMessageText(found.messageText, '\n'))
    },
  },
  undefined,
  undefined,
  extensions.map((extension) => ({
    extension: extension.slice(1),
    isMixedContent: true,
    scriptKind: ts.ScriptKind.Deferred,
  })),
)

const createProgram = proxyCreateProgram(ts, ts.createProgram, (_, options) => ({
  languagePlugins: [core.createVueLanguagePlugin(ts, options.options, vueOptions, (id) => id)],
}))
const program = createProgram({
  rootNames: parsed.fileNames,
  options: parsed.options,
  projectReferences: parsed.projectReferences,
  configFileParsingDiagnostics: parsed.errors,
  host: ts.createCompilerHost(parsed.options),
})

const found = []
if (number === 1) {
  found.push(
    ...program.getConfigFileParsingDiagnostics(),
    // TypeScript's own list of extensions lacks the ones the plugin adds, which vue-tsc patches into it.
    ...program.getOptionsDiagnostics().filter(({ code }) => code !== 6054),
    ...program.getSyntacticDiagnostics(),
    ...program.getGlobalDiagnostics(),
  )
}
// Neighbours use the same types, so a share takes whole folders, the largest first.
const folders = new Map()
const affected = changes && affectedBy(readFileSync(changes, 'utf8').split('\n').filter(Boolean))
for (const source of program.getSourceFiles()) {
  if (program.isSourceFileFromExternalLibrary(source) || source.isDeclarationFile) continue
  if (affected && !affected.has(source.fileName)) continue
  const folder = path.dirname(source.fileName)
  const entry = folders.get(folder) ?? { size: 0, sources: [] }
  entry.size += source.text.length
  entry.sources.push(source)
  folders.set(folder, entry)
}
const shares = Array.from({ length: count }, () => ({ size: 0, sources: [] }))
for (const { size, sources } of [...folders.values()].sort((a, b) => b.size - a.size)) {
  const lightest = shares.reduce((least, one) => (one.size < least.size ? one : least))
  lightest.size += size
  lightest.sources.push(...sources)
}
for (const source of shares[number - 1].sources) {
  if (affected) console.log(`checked ${path.relative(process.cwd(), source.fileName)}`)
  found.push(...program.getSemanticDiagnostics(source))
}
if (changes && !affected && number === 1) console.log('checked everything')
const host = {
  getCurrentDirectory: () => process.cwd(),
  getCanonicalFileName: (name) => name,
  getNewLine: () => '\n',
}
process.stdout.write(ts.formatDiagnostics(ts.sortAndDeduplicateDiagnostics(found), host))
process.exitCode = found.length ? 2 : 0

// A file's errors depend on it and on what it imports, directly or not. Returns null where a change can affect every file.
function affectedBy(changed) {
  if (changed.some((name) => /(^|\/)(package\.json|pnpm-[^/]*|tsconfig[^/]*)$|\.d\.ts$|^scripts\//.test(name))) return null
  const importers = new Map()
  for (const source of program.getSourceFiles()) {
    if (program.isSourceFileFromExternalLibrary(source)) continue
    for (const literal of source.imports ?? []) {
      const target = program.getResolvedModuleFromModuleSpecifier(literal, source)?.resolvedModule?.resolvedFileName
      if (!target) continue
      if (!importers.has(target)) importers.set(target, [])
      importers.get(target).push(source.fileName)
    }
  }
  const reached = new Set(changed.map((name) => path.resolve(name)))
  for (const name of reached) {
    const source = program.getSourceFile(name)
    // A changed module can declare for every file, and one that is gone has importers this program no longer ties to it.
    if (source ? /declare (global|module)/.test(source.text) : /\/frontend\/.*(?<!\.test)\.([cm]?[jt]sx?|vue)$/.test(name)) return null
  }
  for (const name of reached) for (const importer of importers.get(name) ?? []) reached.add(importer)
  return reached
}
