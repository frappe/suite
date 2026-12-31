import { describe, expect, it } from 'vitest'

import { api } from './__fixtures__/generated'
import { contractValidators } from './contract'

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

  it('checks bytes sent and returned, and shared types nested in an answer', () => {
    const contract = {
      $defs: {
        Received: {
          type: 'object',
          properties: { range: { $ref: '#/$defs/Range' } },
          required: ['range'],
        },
        Range: { type: 'array', items: { type: 'integer' } },
      },
      operations: [
        {
          id: 'send',
          method: 'PUT',
          path: 'uploads/{id}',
          stream: true,
          output: { $ref: '#/$defs/Received' },
        },
        { id: 'download', method: 'GET', path: 'files', stream: true, bytes: true },
        { id: 'convert', method: 'POST', path: 'convert', stream: true, bytes: true },
      ],
    }
    const send = contractValidators(contract, 'send')
    expect(() => send.validateInput({ id: 'u1' })).toThrow(/chunk is required/)
    expect(() => send.validateInput({ id: 'u1', chunk: new Blob() })).not.toThrow()
    expect(() => send.validateOutput({ range: [0, 1] })).not.toThrow()
    expect(() => send.validateOutput({ range: ['0'] })).toThrow()

    const download = contractValidators(contract, 'download')
    expect(() => download.validateInput({ chunk: new Blob() })).toThrow(/not allowed/)
    expect(() => download.validateOutput({})).toThrow(/Expected Blob/)
    expect(() => download.validateOutput(new Blob())).not.toThrow()

    const convert = contractValidators(contract, 'convert')
    expect(() => convert.validateInput({})).toThrow(/chunk is required/)
    expect(() => convert.validateOutput({})).toThrow(/Expected Blob/)
  })
})
