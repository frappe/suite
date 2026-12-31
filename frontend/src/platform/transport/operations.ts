import type {
  EntityDeclaration,
  HttpMethod,
  MutationRef,
  PageCapability,
  PageRef,
  QueryRef,
  Validators,
} from './index'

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
