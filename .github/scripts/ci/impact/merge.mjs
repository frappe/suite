// merge.mjs <map> <suite> <directory>...: put what a suite's tests ran, as the recorders in those directories wrote it, into the map.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [target, suite, ...directories] = process.argv.slice(2)
const map = existsSync(target) ? JSON.parse(readFileSync(target, 'utf8')) : {}
const ran = new Map()
const failed = new Set()
for (const directory of directories)
  if (existsSync(path.join(directory, 'failed'))) for (const test of readFileSync(path.join(directory, 'failed'), 'utf8').split('\n')) failed.add(test)
for (const directory of directories)
  for (const name of readdirSync(directory).filter((name) => name.endsWith('.tsv')))
    for (const line of readFileSync(path.join(directory, name), 'utf8').split('\n')) {
      const [test, file] = line.split('\t')
      // One that failed may have stopped short, and what runs before the first test belongs to all.
      if (!file || failed.has(test) || test === '*') continue
      if (!ran.has(test)) ran.set(test, new Set())
      ran.get(test).add(file)
    }
const files = [...new Set([...ran.values()].flatMap((set) => [...set]))].sort()
const index = new Map(files.map((file, position) => [file, position]))
map[suite] = {
  files,
  tests: Object.fromEntries([...ran].map(([test, set]) => [test, [...set].map((file) => index.get(file)).sort((a, b) => a - b)])),
}
writeFileSync(target, JSON.stringify(map))
console.log(`${suite}: ${ran.size} tests, ${files.length} files`)
