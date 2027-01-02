import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { format } from 'oxfmt'

import { inputSchemaOf, sendsBytes } from '../frontend/src/platform/transport/operations.ts'

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const frontendRoot = path.join(appRoot, 'frontend')
const {
  $schema: _schema,
  ignorePatterns: _ignorePatterns,
  ...formatConfig
} = JSON.parse(await fs.readFile(path.join(appRoot, '.oxfmtrc.json'), 'utf8'))
const validators = `
import type { Validators } from '@/platform/transport'
import { contractValidators } from '@/platform/transport/contract'

import contract from './contract.json'

export const validatorsOf = <I, O>(id: string): Validators<I, O> => contractValidators(contract, id)
`

const checking = process.argv.includes('--check')
const contracts = await Array.fromAsync(fs.glob('src/**/contract.json', { cwd: frontendRoot }))
for (const source of contracts) {
  const contractPath = path.join(frontendRoot, source)
  const contract = JSON.parse(await fs.readFile(contractPath, 'utf8'))
  for (const [name, code] of [
    ['generated.ts', references(contract)],
    ['validators.ts', validators],
  ]) {
    const target = path.join(path.dirname(contractPath), name)
    const { code: formatted, errors } = await format(
      target,
      `// Generated from ${source}. Do not edit.${code}`,
      formatConfig,
    )
    if (errors.length) {
      throw new Error(`${target}: format failed: ${errors.map((e) => e.message).join('; ')}`)
    }
    if (!checking) await fs.writeFile(target, formatted)
    else if ((await fs.readFile(target, 'utf8').catch(() => '')) !== formatted)
      throw new Error(`${target}: contract drift; run pnpm generate:contract`)
  }
}
console.log(`${checking ? 'Checked' : 'Generated'} ${contracts.length} contracts.`)

function references({ owner, prefix, $defs, operations }) {
  const types = new Map()
  const declare = (name, type) => {
    if (types.has(name)) throw new Error(`${owner}: two types are named ${name}`)
    types.set(name, `export type ${name} = ${type}`)
  }
  for (const [name, schema] of Object.entries($defs)) declare(pascal(name), typeOf(schema))

  const api = {}
  for (const operation of operations) {
    const name = pascal(operation.id)
    const input = typeOf(inputSchemaOf(operation))
    declare(`${name}Input`, sendsBytes(operation) ? `${input} & { chunk: Blob }` : input)
    declare(`${name}Output`, operation.bytes ? 'Blob' : typeOf(operation.output ?? {}))

    const branch = operation.publicName.split('.')
    const leaf = branch.pop()
    branch.reduce((node, key) => (node[key] ??= {}), api)[leaf] = reference(operation, name)
  }

  return `
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(${literal(owner)}, ${literal(prefix)}, () => import('./validators'))

${[...types.values()].join('\n\n')}

export const api = ${tree(api)} as const
`
}

function reference(operation, name) {
  const { id, kind, publicName, method, path: address, page, entity, envelope, bytes } = operation
  const errors = (operation.errors ?? []).map(literal).join(' | ')
  const facts = {
    entity,
    envelope,
    bytes,
    empty: operation.output?.type === 'null' || undefined,
    body: sendsBytes(operation) ? 'chunk' : undefined,
  }
  const types = [`${name}Input`, `${name}Output`]
  if (page) types.push(`${name}Output[${literal(page.rows)}][number]`)
  if (errors) types.push(errors)
  const values = [id, publicName, method, address]
  if (page) values.unshift(page)
  if (Object.values(facts).some(Boolean)) values.push(facts)
  return `${page ? 'page' : kind}<${types.join(', ')}>(${values.map(literal).join(', ')})`
}

function tree(node) {
  if (typeof node === 'string') return node
  return `{ ${Object.entries(node)
    .map(([key, child]) => `${literal(key)}: ${tree(child)}`)
    .join(', ')} }`
}

function typeOf(schema) {
  if (schema.$ref) return pascal(schema.$ref.split('/').at(-1))
  if ('const' in schema) return literal(schema.const)
  if (schema.enum) return schema.enum.map(literal).join(' | ')
  const union = schema.anyOf ?? schema.oneOf
  if (union) return union.map((part) => `(${typeOf(part)})`).join(' | ')
  if (Array.isArray(schema.type))
    return schema.type.map((type) => typeOf({ ...schema, type })).join(' | ')
  if (schema.prefixItems) return `[${schema.prefixItems.map(typeOf).join(', ')}]`
  if (schema.type === 'array') return `Array<${typeOf(schema.items ?? {})}>`
  if (schema.type === 'object') return objectType(schema)
  if (schema.type === 'integer') return 'number'
  if (schema.type) return schema.type
  if (Object.keys(schema).length)
    throw new Error(`Cannot write a type for ${JSON.stringify(schema)}`)
  return 'unknown'
}

function objectType({ properties = {}, required = [], additionalProperties }) {
  const fields = Object.entries(properties).map(
    ([key, child]) => `${literal(key)}${required.includes(key) ? '' : '?'}: ${typeOf(child)}`,
  )
  if (additionalProperties)
    fields.push(
      `[key: string]: ${additionalProperties === true ? 'unknown' : typeOf(additionalProperties)}`,
    )
  if (!fields.length && additionalProperties === false) return 'Record<string, never>'
  return `{ ${fields.join('; ')} }`
}

function literal(value) {
  return JSON.stringify(value)
}

function pascal(value) {
  return value.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_match, _separator, letter) =>
    letter.toUpperCase(),
  )
}
