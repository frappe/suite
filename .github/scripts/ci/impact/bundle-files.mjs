import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'

const { bundles } = JSON.parse(gunzipSync(readFileSync(path.join(import.meta.dirname, 'map.json.gz'))))
const settings = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vite*.config.ts', 'tsconfig*.json', 'scripts/build-content.mjs', 'suite/*/content/converter-version.json']
console.log([...new Set([...Object.values(bundles).flat(), ...settings])].join('\n'))
