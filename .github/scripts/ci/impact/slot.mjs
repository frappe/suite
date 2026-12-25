// slot.mjs <slot>: which E2E tests that slot of the run takes, as suite= and shard= for e2e.sh, after affected.mjs.
// Every slot reckons the same answer for all of them, so none waits for a job that plans.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const temp = process.env.RUNNER_TEMP
const folders = { unified: 'unified-frontend', drive: 'drive-backed-apps', meet: 'meet' }
// How much faster than one browser on its own each runs the tests, and the second it starts to.
const slots = [
  { name: 'arm', unified: 2.4, drive: 2.4, start: 40 },
  { name: 'x64-1', unified: 1.8, drive: 1.8, meet: 1.8, start: 40 },
  { name: 'x64-2', unified: 1.8, drive: 1.8, meet: 1.8, start: 40 },
  { name: 'box', unified: 4, drive: 3.5, meet: 3.5, start: 48 },
]
const mail = readFileSync(path.join(temp, 'changed'), 'utf8').split('\n').some((file) => /^(suite\/(mail|calendar|suite_core)\/|pyproject\.toml|\.github\/)/.test(file))
if (mail) slots.pop()

const seconds = {}
for (const [suite, folder] of Object.entries(folders)) {
  const only = JSON.parse(readFileSync(path.join(temp, `only-${suite}`), 'utf8'))
  const times = JSON.parse(readFileSync(path.join(import.meta.dirname, `seconds-${folder}.json`), 'utf8'))
  const tests = only.all ? only.recorded : only.tests
  if (tests.length) seconds[suite] = tests.reduce((sum, test) => sum + (times[test] ?? 3), 0)
}
let best = { end: Infinity, used: Infinity, chosen: [] }
const visit = (chosen) => {
  const slot = slots[chosen.length]
  if (slot) {
    for (const suite of [...Object.keys(seconds), null]) if (suite === null || slot[suite]) visit([...chosen, suite])
    return
  }
  const end = Math.max(0, ...Object.entries(seconds).map(([suite, total]) => {
    const taking = slots.filter((_, index) => chosen[index] === suite)
    const speed = taking.reduce((sum, one) => sum + one[suite], 0)
    return speed ? (total + taking.reduce((sum, one) => sum + one[suite] * one.start, 0)) / speed : Infinity
  }))
  const used = chosen.filter(Boolean).length
  // A second slot has to win more than the time it takes to bring up its bench is worth.
  if (end < best.end - 1 || (end <= best.end + 1 && used < best.used)) best = { end, used, chosen }
}
visit([])
const index = slots.findIndex(({ name }) => name === process.argv[2])
const suite = best.chosen[index]
if (suite) {
  const taking = slots.filter((_, position) => best.chosen[position] === suite)
  const first = Math.min(...taking.map(({ start }) => start))
  console.log(`suite=${suite}\nshard=${taking.indexOf(slots[index]) + 1}/${taking.map((one) => `${one[suite]}@${(one.start - first) * one[suite]}`).join(',')}`)
}
if (mail && process.argv[2] === 'box') console.log('mail=1')
console.error(best, seconds)
