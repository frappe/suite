import type { Validators } from './index'
import { inputSchemaOf, type ContractOperation } from './operations'
import { assertSchema, type Schema } from './schema'

export interface Contract {
  $defs: object
  operations: readonly object[]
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
