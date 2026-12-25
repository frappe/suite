import { writeFileSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../../../..')

export default class {
  tests = {}
  onTestModuleEnd(module) {
    const { importDurations, duration } = module.diagnostic()
    const files = Object.keys(importDurations ?? {}).map((id) => path.relative(root, id.replace(/[?#].*$/, '')))
    this.tests[path.relative(root, module.moduleId)] = {
      seconds: Math.round(duration) / 1000,
      files: [...new Set(files.values().filter((file) => file.startsWith('frontend/') && !file.includes('node_modules')))],
    }
  }
  onTestRunEnd() {
    writeFileSync(process.env.IMPACT_UNITS, JSON.stringify(this.tests))
  }
}
