import type {
  EntityDeclaration,
  HttpMethod,
  MutationRef,
  PageCapability,
  PageRef,
  QueryRef,
  Validators,
} from './index'
import type { Schema } from './schema'

export interface ContractOperation {
  id: string
  method: HttpMethod
  path: string
  query?: Schema
  body?: Schema
  output?: Schema
  stream?: boolean
  bytes?: boolean
}

type LoadValidators = () => Promise<{ validatorsOf<I, O>(id: string): Validators<I, O> }>

interface Facts {
  entity?: EntityDeclaration
  envelope?: 'message'
  empty?: true
  bytes?: true
  body?: 'chunk'
}

export function pathParamsOf(path: string): string[] {
  return Array.from(path.matchAll(/\{([^}:]+)/g), ([, name]) => name!)
}

export function sendsBytes(operation: ContractOperation): boolean {
  return operation.stream === true && operation.method !== 'GET'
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

export function operationsOf(owner: string, prefix: string, load: LoadValidators) {
  function describe<I, O>(
    id: string,
    publicName: string,
    method: HttpMethod,
    path: string,
    facts?: Facts,
  ) {
    const pathParams = pathParamsOf(path)
    return {
      ...facts,
      id,
      owner,
      publicName,
      method,
      path,
      prefix,
      pathParams,
      nodeParams: pathParams.filter((name) => name === 'node'),
      loadValidators: async () => (await load()).validatorsOf<I, O>(id),
    }
  }
  type Address = Parameters<typeof describe>

  return {
    query: <I, O, E extends string = never>(...address: Address): QueryRef<I, O, E> => ({
      ...describe<I, O>(...address),
      kind: 'query',
    }),
    page: <I, O, Row, E extends string = never>(
      page: PageCapability,
      ...address: Address
    ): PageRef<I, Row, E, O> => ({ ...describe<I, O>(...address), kind: 'query', page }),
    mutation: <I, O, E extends string = never>(...address: Address): MutationRef<I, O, E> => ({
      ...describe<I, O>(...address),
      kind: 'mutation',
    }),
  }
}
