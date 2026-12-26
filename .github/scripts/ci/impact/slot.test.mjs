import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const jobs = ['box', 'two', 'three', 'mail', 'backend']

const outputs = (changed, wanted) => {
  const temp = mkdtempSync(path.join(tmpdir(), 'slot-'))
  writeFileSync(path.join(temp, 'changed'), changed.join('\n'))
  for (const suite of ['unified', 'drive', 'meet']) {
    const tests = Array.from({ length: wanted[suite] ?? 0 }, (_, at) => `${suite} ${at}`)
    writeFileSync(path.join(temp, `only-${suite}`), JSON.stringify({ all: false, tests, recorded: tests }))
  }
  return jobs.map((job) => {
    const { status, stdout, stderr } = spawnSync('node', [path.join(import.meta.dirname, 'slot.mjs'), job], {
      env: { ...process.env, RUNNER_TEMP: temp },
      encoding: 'utf8',
    })
    assert.equal(status, 0, stderr)
    return Object.fromEntries(stdout.split('\n').filter(Boolean).map((line) => line.split('=')))
  })
}

for (const [area, file] of [['mail', 'suite/mail/api.py'], ['backend', 'suite/drive/api.py'], ['frontend', 'frontend/src/main.ts']])
  for (const unified of [0, 1, 200])
    for (const drive of [0, 1, 80])
      for (const meet of [0, 1, 24])
        test(`${area} change with ${unified}, ${drive} and ${meet} browser tests: every one has a job`, () => {
          const wanted = { unified, drive, meet }
          const given = outputs([file], wanted)

          for (const [suite, count] of Object.entries(wanted)) {
            const shards = given.filter((one) => one.suite === suite).map(({ shard }) => shard.split('/'))
            const shared = count ? shards[0]?.[1].split(',').length : 0
            assert.deepEqual(shards.map(([at]) => Number(at)), Array.from({ length: shared }, (_, at) => at + 1))
            assert.equal(shards.length > 0, count > 0)
          }
          assert.equal(given.filter((one) => one.mail).length, area === 'mail' ? 1 : 0)
          assert.equal(given.filter((one) => one.checks).length, area === 'frontend' ? 0 : 1)
        })
