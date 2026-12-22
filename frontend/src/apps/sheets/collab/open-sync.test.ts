import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, expect, it, vi } from 'vitest'

import { openSheetSync, type OpenSheetOptions } from './open-sync'

const { openYjsSync, openNewSync } = vi.hoisted(() => ({
  openYjsSync: vi.fn(),
  openNewSync: vi.fn(() => Promise.resolve<{ state: string }>({ state: 'live' })),
}))
vi.mock('./yjs-sync', () => ({ openYjsSync }))
vi.mock('../sync/editor/start', () => ({ openNewSync }))

const offline = new TypeError('Failed to fetch')
const open = (nodeId: string) =>
  openSheetSync(fromPartial<OpenSheetOptions>({ session: { nodeId } }))

afterEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

it("opens a sheet on the new sync without asking today's sync, so no request fails", async () => {
  expect(await open('new')).toEqual({ state: 'live' })
  expect(openYjsSync).not.toHaveBeenCalled()
})

it("opens today's sheets on today's sync once the new sync says they are old", async () => {
  openNewSync.mockResolvedValueOnce({ state: 'old' })
  openYjsSync.mockResolvedValueOnce({ state: 'unconverted' })
  expect(await open('old')).toEqual({ state: 'unconverted' })
  expect(openNewSync).toHaveBeenCalledOnce()
})

it("doesn't open a sheet the convert gave up on on today's sync, and passes the notice on", async () => {
  openNewSync.mockResolvedValueOnce({ state: 'unmoved' })
  expect(await open('given-up')).toEqual({ state: 'unmoved' })
  expect(openYjsSync).not.toHaveBeenCalled()
})

it("without internet, tries today's sync for a sheet not known to be on the new sync", async () => {
  await open('new')
  openNewSync.mockRejectedValue(offline)
  openYjsSync.mockResolvedValue({ state: 'live' })
  expect(await open('old')).toEqual({ state: 'live' })
  expect(await open('old')).toEqual({ state: 'live' })
  await expect(open('new')).rejects.toBe(offline)
  expect(openYjsSync).toHaveBeenCalledTimes(2)
})

it("keeps the new sync's failure when today's sync can't open the sheet either", async () => {
  openNewSync.mockRejectedValueOnce(offline)
  openYjsSync.mockRejectedValueOnce(Object.assign(new Error('moved'), { reason: 'moved' }))
  await expect(open('new')).rejects.toBe(offline)
})
