import type { Validators } from './index'
import { pathParamsOf } from './operations.ts'
import { assertSchema, type Schema } from './schema.ts'

export interface ContractOperation {
  id: string
  path: string
  query?: Schema
  body?: Schema
  output?: Schema
  stream?: boolean
  bytes?: boolean
}

export interface Contract {
  $defs: object
  operations: readonly object[]
}

export function sendsBytes(operation: ContractOperation): boolean {
  return operation.stream === true && !operation.bytes
}

export function inputSchemaOf(operation: ContractOperation): Schema {
  const properties: Record<string, Schema> = {}
  const required = new Set<string>()
  for (const schema of [operation.query, operation.body]) {
    Object.assign(properties, schema?.properties)
    for (const key of schema?.required ?? []) required.add(key)
  }
  for (const name of pathParamsOf(operation.path)) {
    properties[name] ??= { type: 'string' }
    required.add(name)
  }
  if (sendsBytes(operation)) {
    properties.chunk = {}
    required.add('chunk')
  }
  return { type: 'object', properties, required: [...required], additionalProperties: false }
}

export function contractValidators<I, O>(contract: Contract, id: string): Validators<I, O> {
  // SAFETY: suite.composition.contract writes the file from the route tables, and CI refuses any other content.
  const { $defs, operations } = contract as {
    $defs: Record<string, Schema>
    operations: readonly ContractOperation[]
  }
  const operation = operations.find((row) => row.id === id)
  if (!operation) throw new Error(`The contract has no operation ${id}`)
  const input = inputSchemaOf(operation)
  const { output = {}, bytes } = operation
  return {
    validateInput(value: unknown): asserts value is I {
      assertSchema(value, input, `${id} input`, { $defs })
    },
    validateOutput(value: unknown): asserts value is O {
      if (!bytes) assertSchema(value, output, `${id} output`, { $defs })
      else if (!(value instanceof Blob)) throw new TypeError('Expected Blob')
    },
  }
}
