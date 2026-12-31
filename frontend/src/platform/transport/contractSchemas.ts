import type { Schema } from './schema'

export interface ContractOperation {
  id: string
  method: string
  pathParams?: string[]
  query?: Schema | null
  body?: Schema | null
  output?: Schema | null
  stream?: boolean
  bytes?: boolean
}

export function inputSchemaOf(operation: ContractOperation): Schema {
  const schemas = [operation.query, operation.body].filter((schema) => !!schema)
  const properties: Record<string, Schema> = {}
  const required = new Set<string>()
  let objectOnly = true
  for (const schema of schemas) {
    if (schema.type && schema.type !== 'object') objectOnly = false
    Object.assign(properties, schema.properties ?? {})
    for (const key of schema.required ?? []) required.add(key)
  }
  for (const name of operation.pathParams ?? []) {
    properties[name] ??= { type: 'string' }
    required.add(name)
  }
  if (sendsBytes(operation)) {
    properties.chunk = {}
    required.add('chunk')
  }
  if (!objectOnly)
    return { allOf: [...schemas, { type: 'object', properties, required: [...required] }] }
  return {
    type: 'object',
    properties,
    required: [...required],
    additionalProperties: false,
    $defs: Object.assign({}, ...schemas.map((schema) => schema.$defs ?? {})),
  }
}

export function sendsBytes(operation: ContractOperation): boolean {
  return operation.stream === true && operation.method !== 'GET'
}

export function returnsBytes(operation: ContractOperation): boolean {
  return operation.bytes === true || (operation.stream === true && operation.method === 'GET')
}
