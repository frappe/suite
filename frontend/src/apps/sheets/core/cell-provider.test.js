import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'
import { describe, expect, it, vi } from 'vitest'

import { createCellProvider } from './cell-provider.js'
import { createWorkbookClient } from './client.js'
import { CommandTypes } from './commands.js'
import { createDisplayCache } from './display-cache.js'
import { createWorkerHost } from './worker.js'

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

function fakePort() {
  const host = createWorkerHost()
  const port = {
    onmessage: null,
    postMessage(message) {
      setTimeout(() => port.onmessage?.({ data: host.handle(structuredClone(message)) }), 0)
    },
  }
  return port
}

function stubClient() {
  let version = 0
  const listeners = new Set()
  const client = {
    sheets: ['Sheet1'],
    reads: [],
    getVersion: () => version,
    onVersion(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    bump() {
      version += 1
      for (const cb of listeners) cb(version)
    },
    readViewport: vi.fn(async ({ includeInputs, includeNumbers, ...box }) => {
      client.reads.push(box)
      const values = []
      const inputs = []
      const numbers = []
      for (let r = box.r1; r <= box.r2; r++) {
        const row = []
        const inputRow = []
        for (let c = box.c1; c <= box.c2; c++) {
          row.push(`r${r}c${c}`)
          inputRow.push(`=r${r}c${c}`)
          if (c % 2 === 0) numbers.push(r - box.r1, c - box.c1)
        }
        values.push(row)
        inputs.push(inputRow)
      }
      return {
        values,
        ...(includeInputs && { inputs }),
        ...(includeNumbers && { numbers }),
      }
    }),
  }
  return client
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function setup(opts = {}) {
  const client = stubClient()
  const cache = createDisplayCache()
  const requestRender = vi.fn()
  const provider = createCellProvider({
    client,
    cache,
    requestRender,
    overscanRows: 0,
    overscanCols: 0,
    ...opts,
  })
  return { client, cache, requestRender, provider }
}

describe('cell provider', () => {
  it('returns blank on a miss, then the value after the refill', async () => {
    const { provider, requestRender } = setup()
    expect(provider.getDisplay('Sheet1', 2, 3)).toBe('')
    await settle()
    expect(requestRender).toHaveBeenCalledTimes(1)
    expect(provider.getDisplay('Sheet1', 2, 3)).toBe('r2c3')
  })

  it('reads inputs with the values, so a cell on screen has its input', async () => {
    const { provider, client } = setup()
    expect(provider.getInput('Sheet1', 2, 3)).toBeUndefined()
    await settle()
    expect(client.readViewport).toHaveBeenCalledWith(
      expect.objectContaining({ includeInputs: true }),
    )
    expect(provider.getInput('Sheet1', 2, 3)).toBe('=r2c3')
    expect(provider.getDisplay('Sheet1', 2, 3)).toBe('r2c3')
  })

  it('reads which cells hold a number, so the grid can align them', async () => {
    const { provider, client } = setup()
    expect(provider.isNumber('Sheet1', 2, 3)).toBeUndefined()
    await settle()
    expect(client.readViewport).toHaveBeenCalledWith(
      expect.objectContaining({ includeNumbers: true }),
    )
    expect(provider.isNumber('Sheet1', 2, 3)).toBe(false)
    expect(provider.isNumber('Sheet1', 2, 4)).toBeUndefined()
    await settle()
    expect(provider.isNumber('Sheet1', 2, 4)).toBe(true)
  })

  it('turns one paint worth of misses into one read of their bounding box', async () => {
    const { provider, client } = setup()
    for (let r = 1; r <= 3; r++) for (let c = 1; c <= 4; c++) provider.getDisplay('Sheet1', r, c)
    await settle()
    expect(client.reads).toEqual([{ sheet: 'Sheet1', r1: 1, c1: 1, r2: 3, c2: 4 }])
  })

  it('adds overscan, clamped at row and column 1', async () => {
    const { provider, client } = setup({ overscanRows: 5, overscanCols: 2 })
    provider.getDisplay('Sheet1', 3, 2)
    await settle()
    expect(client.reads[0]).toEqual({ sheet: 'Sheet1', r1: 1, c1: 1, r2: 8, c2: 4 })
  })

  it('does not read again for cells already cached', async () => {
    const { provider, client } = setup()
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    expect(client.reads).toHaveLength(1)
  })

  it('on a version bump, paints the last value and refetches', async () => {
    const { provider, client, requestRender } = setup()
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    client.bump()
    expect(requestRender).toHaveBeenCalledTimes(2)
    expect(provider.getDisplay('Sheet1', 1, 1)).toBe('r1c1')
    expect(provider.getInput('Sheet1', 1, 1)).toBeUndefined()
    expect(provider.peekInput('Sheet1', 1, 1)).toBe('=r1c1')
    await settle()
    expect(client.reads).toHaveLength(2)
  })

  it('drops a read that finished after the version moved', async () => {
    const { provider, client, cache } = setup()
    let reply
    client.readViewport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve
        }),
    )
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    client.bump()
    reply({ values: [['stale']] })
    await settle()
    expect(cache.get('Sheet1', 1, 1)).toBeUndefined()
  })

  it('forgets misses from a sheet the canvas stopped painting', async () => {
    const { provider, client } = setup()
    provider.getDisplay('Sheet1', 1, 1)
    provider.getDisplay('Sheet2', 5, 5)
    await settle()
    expect(client.reads).toEqual([{ sheet: 'Sheet2', r1: 5, c1: 5, r2: 5, c2: 5 }])
  })

  it('reports a failed read and does not repaint', async () => {
    const onError = vi.fn()
    const { provider, client, requestRender } = setup({ onError })
    client.readViewport.mockRejectedValueOnce(new Error('read failed'))
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(requestRender).not.toHaveBeenCalled()
  })

  it('reports a failed read of a sheet that never existed', async () => {
    const onError = vi.fn()
    const { provider, client } = setup({ onError })
    client.readViewport.mockRejectedValueOnce(new Error('unknown sheet "Nope"'))
    provider.getDisplay('Nope', 1, 1)
    await settle()
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('drops quietly a read of a sheet renamed while the read waited', async () => {
    const onError = vi.fn()
    const client = await createWorkbookClient({ port: fakePort() })
    const provider = createCellProvider({
      client,
      cache: createDisplayCache(),
      requestRender: () => {},
      onError,
    })
    const read = vi.spyOn(client, 'readViewport')
    provider.getDisplay('Sheet1', 1, 1)
    client.dispatch({
      id: 'rename',
      actor: 'test',
      ts: 1,
      type: CommandTypes.renameSheet,
      payload: { sheet: 'Sheet1', name: 'Data' },
    })
    await vi.waitFor(() => expect(read).toHaveBeenCalled())
    await expect(read.mock.results[0]?.value).rejects.toThrow('unknown sheet "Sheet1"')
    await settle()
    expect(client.sheets).toEqual(['Data'])
    expect(onError).not.toHaveBeenCalled()
    provider.dispose()
    client.terminate()
  })

  it('catches the cache up to a client that is already past version 0', async () => {
    const client = stubClient()
    client.bump()
    client.bump()
    const cache = createDisplayCache()
    const provider = createCellProvider({
      client,
      cache,
      requestRender: () => {},
      overscanRows: 0,
      overscanCols: 0,
    })
    provider.getDisplay('Sheet1', 1, 1)
    await settle()
    expect(provider.getDisplay('Sheet1', 1, 1)).toBe('r1c1')
  })

  it('keeps a typed value unknown, not "not a number", until the engine reads it back', async () => {
    const { provider, cache, client } = setup()
    provider.getDisplay('Sheet1', 2, 4)
    await settle()
    expect(provider.hasFinalValue('Sheet1', 2, 4)).toBe(true)

    cache.setProvisional('Sheet1', 2, 4, '1234')
    expect(provider.isNumber('Sheet1', 2, 4)).toBeUndefined()
    expect(provider.hasFinalValue('Sheet1', 2, 4)).toBe(false)

    cache.settleProvisional('Sheet1', 2, 4, true)
    client.bump()
    expect(provider.getDisplay('Sheet1', 2, 4)).toBe('1234')
    expect(provider.isNumber('Sheet1', 2, 4)).toBeUndefined()
    expect(provider.hasFinalValue('Sheet1', 2, 4)).toBe(false)

    await settle()
    expect(provider.isNumber('Sheet1', 2, 4)).toBe(true)
    expect(provider.hasFinalValue('Sheet1', 2, 4)).toBe(true)
  })

  it('has no final value for a cell it never read', () => {
    const { provider } = setup()
    expect(provider.hasFinalValue('Sheet1', 9, 9)).toBe(false)
  })

  it('stops listening after dispose', async () => {
    const { provider, client, requestRender } = setup()
    provider.dispose()
    client.bump()
    expect(requestRender).not.toHaveBeenCalled()
  })
})
