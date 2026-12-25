import { appendFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// Tells the recorders which test runs. Its names are those that shard.mjs gives tests.
export default class {
  onBegin(config) {
    this.root = config.rootDir
  }
  nameOf(test) {
    const [, project, , ...titles] = test.titlePath()
    return `[${project}] › ${path.relative(this.root, test.location.file)} › ${titles.join(' › ')}`
  }
  onTestBegin(test) {
    const current = path.join(process.env.IMPACT_DIR, 'current')
    writeFileSync(`${current}.new`, this.nameOf(test))
    renameSync(`${current}.new`, current)
  }
  onTestEnd(test, result) {
    if (!['passed', 'skipped'].includes(result.status)) appendFileSync(path.join(process.env.IMPACT_DIR, 'failed'), `${this.nameOf(test)}\n`)
  }
  printsToStdio() {
    return false
  }
}
