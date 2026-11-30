import { execSync } from 'node:child_process'
import { lstatSync, readlinkSync, unlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const checkout = resolve(appRoot, 'frappe-ui')
const linkPath = resolve(appRoot, 'node_modules/frappe-ui')
const stat = lstatSync(linkPath, { throwIfNoEntry: false })

if (stat?.isSymbolicLink() && resolve(dirname(linkPath), readlinkSync(linkPath)) === checkout) {
  console.log('↩  Unlinking local frappe-ui; restoring the published package…')
  unlinkSync(linkPath)
  execSync('pnpm install --frozen-lockfile', { cwd: appRoot, stdio: 'inherit' })
  console.log('✓ frappe-ui restored from the registry')
}
