import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import '../test-workbook'

import { NEW_TAB, type Axis } from '../ids'
import type { TabLines } from '../lists'
import { cases, runCase } from './simulation/cases'
import { HARSH, makeScript, REAL, SIZED } from './simulation/people'
import { TestServer, type Answer, type Push } from './simulation/server'
import { World } from './simulation/world'

describe('people working on one sheet at the same time', { timeout: 60_000 }, () => {
  it.each(cases)('%s', async (_, one) => {
    const result = await runCase(one)
    expect(result.failures).toEqual([])
    expect(result.isRight).toBe(true)
  })

  it.each([
    [2, 'realistic', REAL],
    [5, 'realistic', REAL],
    [2, 'harsh', HARSH],
    [5, 'harsh', HARSH],
    [20, 'harsh', HARSH],
  ])('%i people end up with the same sheet (%s)', async (people, _, mix) => {
    const seeds = people === 20 ? [1] : [1, 2, 3]
    for (const seed of seeds) {
      const { failures } = await new World(makeScript(seed, people, mix)).run()
      expect(failures).toEqual([])
    }
  })

  it.each([2, 3])(
    '%i people deleting end rows and adding rows end up with the same size',
    async (people) => {
      for (const seed of [1, 2, 3, 4, 5]) {
        const { failures } = await new World(makeScript(seed, people, SIZED)).run()
        expect(failures).toEqual([])
      }
    },
  )

  it('also when IronCalc refuses some changes', async () => {
    for (const seed of [1, 2, 3]) {
      const { failures } = await new World(makeScript(seed, 3, HARSH, true)).run()
      expect(failures).toEqual([])
    }
  })
})

type RecordedEvent =
  | { do: 'session'; user: string; browser: number }
  | { do: 'push'; push: Push; answer: { epoch: number; head: number; answers: Answer[] } }
  | { do: 'copy'; rev: number; tabs: TabLines[] }
  | { do: 'void' | 'trim'; rev: number }

const RECORDED_APPLY = 1

interface RecordedRun {
  name: string
  start: { tabs: TabLines[]; new_tab: Record<Axis, number>; max_bytes: number }
  events: RecordedEvent[]
}

describe('the test server', () => {
  const file = path.join(import.meta.dirname, '../__fixtures__/recorded-answers.json.gz')
  const runs: RecordedRun[] = JSON.parse(gunzipSync(fs.readFileSync(file)).toString())

  it.each(runs)('answers as recorded: $name', ({ start, events }) => {
    const tabs = { ...NEW_TAB }
    Object.assign(NEW_TAB, start.new_tab)
    const server = new TestServer(start.tabs, { maxChars: start.max_bytes })
    server.apply = RECORDED_APPLY
    for (const event of events) {
      if (event.do === 'session') server.session(`${event.user}${event.browser}`)
      else if (event.do === 'copy') server.copies.set(event.rev, event.tabs)
      else if (event.do === 'void') server.void(event.rev)
      else if (event.do === 'trim') server.trim(event.rev)
      else {
        const { answers } = server.push(event.push)
        const recorded = event.answer.answers.map(({ seq, rev, saved, refused }) => ({
          seq,
          rev,
          saved,
          refused,
        }))
        expect(answers).toEqual(recorded)
      }
    }
    Object.assign(NEW_TAB, tabs)
  })
})
