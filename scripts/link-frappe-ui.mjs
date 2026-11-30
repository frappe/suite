import { existsSync, lstatSync, readlinkSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const checkout = resolve(appRoot, 'frappe-ui')
const linkPath = resolve(appRoot, 'node_modules/frappe-ui')
const relTarget = relative(dirname(linkPath), checkout)

function lstatOrNull(p) {
  return lstatSync(p, { throwIfNoEntry: false }) ?? null
}

if (!existsSync(checkout)) {
  console.error(`✗ No local frappe-ui checkout at ${checkout}`)
  console.error('  Clone/checkout frappe-ui there, or use `pnpm dev` for the published package.')
  process.exit(1)
}

const stat = lstatOrNull(linkPath)
if (stat?.isSymbolicLink() && resolve(dirname(linkPath), readlinkSync(linkPath)) === checkout) {
  console.log('✓ frappe-ui already linked to local checkout')
  process.exit(0)
}

if (stat?.isSymbolicLink()) unlinkSync(linkPath)
else if (stat) rmSync(linkPath, { recursive: true, force: true })
symlinkSync(relTarget, linkPath)
console.log(`✓ Linked node_modules/frappe-ui -> ${relTarget} (local checkout)`)
