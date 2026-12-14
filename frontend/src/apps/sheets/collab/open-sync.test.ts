import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it, vi } from 'vitest'

import { openSheetSync, type OpenSheetOptions } from './open-sync'

const { openYjsSync, openNewSync } = vi.hoisted(() => ({
  openYjsSync: vi.fn(),
  openNewSync: vi.fn(() => Promise.resolve({ state: 'live' })),
}))
vi.mock('./yjs-sync', () => ({ openYjsSync }))
vi.mock('../sync/editor/start', () => ({ openNewSync }))

const moved = Object.assign(new Error('moved'), { reason: 'moved' })
const offline = new TypeError('Failed to fetch')
const open = (nodeId: string) =>
  openSheetSync(fromPartial<OpenSheetOptions>({ session: { nodeId } }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  localStorage.clear()
})

it("opens a moved sheet on the new sync, and today's sheets as before", async () => {
  openYjsSync.mockRejectedValueOnce(moved)
  expect(await open('new')).toEqual({ state: 'live' })
  openYjsSync.mockResolvedValueOnce({ state: 'unconverted' })
  expect(await open('old')).toEqual({ state: 'unconverted' })
  expect(openNewSync).toHaveBeenCalledTimes(1)
})

it('without internet, tries the new sync only for a sheet known to be on it', async () => {
  openYjsSync.mockRejectedValueOnce(moved)
  await open('new')
  vi.stubGlobal('navigator', { onLine: false })
  openYjsSync.mockRejectedValue(offline)
  expect(await open('new')).toEqual({ state: 'live' })
  await expect(open('old')).rejects.toBe(offline)
  expect(openNewSync).toHaveBeenCalledTimes(2)
})

it("opens a sheet this device saw move straight on the new sync, without asking today's sync", async () => {
  openYjsSync.mockRejectedValueOnce(moved)
  await open('new')

  expect(await open('new')).toEqual({ state: 'live' })
  expect(openYjsSync).toHaveBeenCalledOnce()
  expect(openNewSync).toHaveBeenCalledTimes(2)
})
