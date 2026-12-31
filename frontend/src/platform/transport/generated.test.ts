import { describe, expect, it } from 'vitest'

import { api } from './__fixtures__/generated'
import { contractValidators } from './contractValidators'

describe('generated contract fixture', () => {
  it('emits nested operations and lazy typed input validators', async () => {
    const validators = await api.nodes.get.loadValidators?.()
    expect(api.nodes.rename).toMatchObject({
      method: 'PATCH',
      path: 'nodes/{node}',
      nodeParams: ['node'],
      entity: { tag: 'Drive Node', id: 'name', version: 'modified' },
    })
    expect(() => validators?.validateInput({ expand: [] })).toThrow(/node is required/)
    expect(() => validators?.validateInput({ node: 'n1', extra: true })).toThrow(/not allowed/)
    expect(() => validators?.validateInput({ node: 'n1', expand: ['breadcrumbs'] })).not.toThrow()
  })

  it('requires bytes where an upload sends them and a download returns them', () => {
    const contract = {
      operations: [
        { id: 'send', method: 'PUT', path: 'uploads/{id}', pathParams: ['id'], stream: true },
        { id: 'download', method: 'GET', path: 'files', stream: true },
      ],
    }
    const send = contractValidators(contract, 'send')
    expect(() => send.validateInput({ id: 'u1' })).toThrow(/chunk is required/)
    expect(() => send.validateInput({ id: 'u1', chunk: new Blob() })).not.toThrow()
    expect(() => send.validateOutput({ received: 1 })).not.toThrow()

    const download = contractValidators(contract, 'download')
    expect(() => download.validateInput({ chunk: new Blob() })).toThrow(/not allowed/)
    expect(() => download.validateOutput({})).toThrow(/Expected Blob/)
    expect(() => download.validateOutput(new Blob())).not.toThrow()
  })
})
