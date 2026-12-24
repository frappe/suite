import { renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// Tells the recorders which test runs. Its names are those that shard.mjs gives tests.
export default class {
  onBegin(config) {
    this.root = config.rootDir
  }
  onTestBegin(test) {
    const [, project, , ...titles] = test.titlePath()
    const current = path.join(process.env.IMPACT_DIR, 'current')
    writeFileSync(`${current}.new`, `[${project}] › ${path.relative(this.root, test.location.file)} › ${titles.join(' › ')}`)
    renameSync(`${current}.new`, current)
  }
  printsToStdio() {
    return false
  }
}
