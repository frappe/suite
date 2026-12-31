import { inputSchemaOf, returnsBytes, type ContractOperation } from './contractSchemas'
import type { Validators } from './index'
import { assertSchema } from './schema'

export interface Contract {
  operations: readonly unknown[]
}

export function contractValidators<I, O>(contract: Contract, id: string): Validators<I, O> {
  // SAFETY: suite.composition.contract writes the file, and the generator refuses a malformed operation.
  const operations = contract.operations as readonly ContractOperation[]
  const operation = operations.find((row) => row.id === id)
  if (!operation) throw new Error(`The contract has no operation ${id}`)
  const input = inputSchemaOf(operation)
  const output = operation.output ?? {}
  return {
    validateInput(value: unknown): asserts value is I {
      assertSchema(value, input, `${id} input`)
    },
    validateOutput(value: unknown): asserts value is O {
      if (!returnsBytes(operation)) assertSchema(value, output, `${id} output`)
      else if (!(value instanceof Blob)) throw new TypeError('Expected Blob')
    },
  }
}
