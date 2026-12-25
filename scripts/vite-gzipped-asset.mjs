import fs from 'node:fs'
import { gzipSync } from 'node:zlib'

const QUERY = '?gzipped-url'
const PREFIX = '\0gzipped:'
const UNPACKED = '\0suite-unpacked-asset'

export function gzippedAsset() {
  let isBuild = false
  return {
    name: 'suite-gzipped-asset',
    enforce: 'pre',
    configResolved(config) {
      isBuild = config.command === 'build'
    },
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return
      if (!isBuild) return UNPACKED
      const file = await this.resolve(source.slice(0, -QUERY.length), importer)
      return file && PREFIX + file.id
    },
    load(id) {
      if (id === UNPACKED) return 'export default undefined'
      if (!id.startsWith(PREFIX)) return
      const file = id.slice(PREFIX.length)
      const reference = this.emitFile({
        type: 'asset',
        name: `${file.split('/').at(-1)}.bin`,
        source: gzipSync(fs.readFileSync(file), { level: 9 }),
      })
      return `export default import.meta.ROLLUP_FILE_URL_${reference}`
    },
  }
}
