import { readFileSync } from 'node:fs'
import path from 'node:path'

const temp = process.env.RUNNER_TEMP
const folders = { unified: 'unified-frontend', drive: 'drive-backed-apps', meet: 'meet' }
const slots = [
  { name: 'box', unified: 5.5, drive: 4.5, meet: 4, start: 36 },
  { name: 'x64-1', unified: 1.5, drive: 1.5, meet: 1.5, start: 40 },
  { name: 'x64-2', unified: 1.5, drive: 1.5, meet: 1.5, start: 40 },
  { name: 'arm', unified: 2, drive: 2, start: 52 },
]
const checksSlot = 'x64-2'
const changed = readFileSync(path.join(temp, 'changed'), 'utf8').split('\n')
const backend = changed.some((file) => /^(suite\/|skills\/|pyproject\.toml|\.coveragerc|\.github\/)/.test(file))
const mail = changed.some((file) => /^(suite\/(mail|calendar|suite_core)\/|pyproject\.toml|\.github\/)/.test(file))
if (mail) slots.shift()

const seconds = {}
for (const [suite, folder] of Object.entries(folders)) {
  const only = JSON.parse(readFileSync(path.join(temp, `only-${suite}`), 'utf8'))
  const times = JSON.parse(readFileSync(path.join(import.meta.dirname, `seconds-${folder}.json`), 'utf8'))
  const tests = only.all ? only.recorded : only.tests
  if (tests.length) seconds[suite] = tests.reduce((sum, test) => sum + (times[test] ?? 3), 0)
}
const share = (open) => {
  let best = { end: Infinity, used: Infinity, chosen: [] }
  const visit = (chosen) => {
    const slot = open[chosen.length]
    if (slot) {
      for (const suite of [...Object.keys(seconds), null]) if (suite === null || slot[suite]) visit([...chosen, suite])
      return
    }
    const ends = Object.entries(seconds).map(([suite, total]) => {
      const taking = open.filter((_, index) => chosen[index] === suite)
      const speed = taking.reduce((sum, one) => sum + one[suite], 0)
      return speed ? (total + taking.reduce((sum, one) => sum + one[suite] * one.start, 0)) / speed : Infinity
    })
    const end = Math.max(0, ...ends)
    const used = chosen.filter(Boolean).length
    if (end < best.end - 1 || (end <= best.end + 1 && used < best.used)) best = { end, used, chosen, open }
  }
  visit([])
  return best
}
const spare = share(slots.filter(({ name }) => name !== checksSlot))
const whole = share(slots)
const checksHere = backend && (spare.end <= 58 || spare.end <= whole.end + 5)
const { chosen, open } = checksHere ? spare : whole
const index = open.findIndex(({ name }) => name === process.argv[2])
const suite = chosen[index]
if (suite) {
  const taking = open.filter((_, position) => chosen[position] === suite)
  const first = Math.min(...taking.map(({ start }) => start))
  console.log(`suite=${suite}\nshard=${taking.indexOf(open[index]) + 1}/${taking.map((one) => `${one[suite]}@${(one.start - first) * one[suite]}`).join(',')}`)
}
if (mail && process.argv[2] === 'box') console.log('mail=1')
if (backend && process.argv[2] === (checksHere ? checksSlot : 'backend')) console.log('checks=1')
const lintSlot = 'x64-1'
if (process.argv[2] === (chosen[open.findIndex(({ name }) => name === lintSlot)] ? 'types' : lintSlot)) console.log('lint=1')
const idle = !chosen[open.findIndex(({ name }) => name === checksSlot)] && !checksHere
if (process.argv[2] === (idle ? checksSlot : 'python')) console.log('python=1')
console.error(seconds, chosen, checksHere)
