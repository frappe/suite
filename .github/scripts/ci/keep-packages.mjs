import { existsSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import path from 'node:path'

const [directory, ...roots] = process.argv.slice(2)
const modules = path.resolve(directory)
const kept = new Set()
const queue = [...roots]
while (queue.length) {
  const name = queue.pop()
  const manifest = path.join(modules, name, 'package.json')
  if (kept.has(name) || !existsSync(manifest)) continue
  kept.add(name)
  const { dependencies = {}, optionalDependencies = {} } = JSON.parse(readFileSync(realpathSync(manifest), 'utf8'))
  queue.push(...Object.keys(dependencies), ...Object.keys(optionalDependencies))
}
for (const entry of readdirSync(modules)) {
  const names = entry.startsWith('@') ? readdirSync(path.join(modules, entry)).map((name) => `${entry}/${name}`) : [entry]
  for (const name of names) if (!kept.has(name)) rmSync(path.join(modules, name), { recursive: true })
}
