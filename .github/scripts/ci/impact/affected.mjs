// affected.mjs: write what the commit's change against its first parent can reach into $RUNNER_TEMP:
//   changed        the changed files
//   units          the unit test files, one a line
//   only-<suite>   JSON { all, tests, recorded } for shard.mjs or the backend's module list
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

import { affected, affectedUnits } from './select.mjs'

const out = (name, text) => writeFileSync(path.join(process.env.RUNNER_TEMP, name), text)
const map = JSON.parse(gunzipSync(readFileSync(path.join(import.meta.dirname, 'map.json.gz'))))
const changed = execFileSync('git', ['diff', '--no-renames', '--name-only', 'HEAD^', 'HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean)
out('changed', changed.join('\n') + '\n')

const { why, tests } = affected({ map, changed, base: 'HEAD^' })
console.log(why)
for (const [suite, chosen] of Object.entries(tests)) {
  const recorded = Object.keys(map[suite].tests)
  out(`only-${suite}`, JSON.stringify({ all: chosen === null, tests: [...(chosen ?? [])], recorded }))
  console.log(`${suite}: ${chosen === null ? 'all' : chosen.size} of ${recorded.length}`)
}
const units = affectedUnits(changed)
out('units', units === null ? '*\n' : units.map((file) => `${file}\n`).join(''))
console.log(`unit test files: ${units === null ? 'all' : units.length}`)
