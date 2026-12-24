import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend')
const summary = JSON.parse(
  fs.readFileSync(path.join(frontendRoot, 'test-results/coverage/coverage-summary.json'), 'utf8'),
)
const reported = new Set(
  Object.keys(summary).map((file) =>
    path.relative(frontendRoot, file.replaceAll('\\', '/')).replaceAll('\\', '/'),
  ),
)
const eligible = fs
  .readdirSync(path.join(frontendRoot, 'src'), { recursive: true })
  .map((file) => `src/${file.replaceAll('\\', '/')}`)
  .filter(
    (file) =>
      /\.(js|ts|vue)$/.test(file) &&
      !/\.(test\.(js|ts)|d\.ts)$/.test(file) &&
      !/(^|\/)test-utils\.(js|ts)$/.test(file) &&
      !file.includes('/__fixtures__/') &&
      !file.startsWith('src/test/') &&
      !file.startsWith('src/apps/sheets/core/ironcalc-gate/'),
  )
const missing = eligible.filter((file) => !reported.has(file)).sort()
if (missing.length) {
  console.error(`Coverage omitted ${missing.length} production sources:\n${missing.join('\n')}`)
  process.exitCode = 1
} else {
  console.log(`Coverage includes all ${eligible.length} eligible production sources.`)
}
