import { expect, it } from 'vitest'

import { api } from './api'
import type { Operation } from './index'
import { registration } from './policy'

type Tree = Operation | { readonly [name: string]: Tree }

function isOperation(node: Tree): node is Operation {
  return typeof node.kind === 'string'
}

function operations(node: Tree): Operation[] {
  return isOperation(node) ? [node] : Object.values(node).flatMap(operations)
}

it('says what every change to Suite invalidates, without which the client refuses to send it', () => {
  const changes = operations(api).filter((operation) => operation.kind === 'mutation')
  expect(changes.length).toBeGreaterThan(20)
  for (const change of changes) expect(() => registration.policy(change), change.id).not.toThrow()
})
