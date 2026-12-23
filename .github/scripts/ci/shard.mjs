// Choose one shard's E2E tests so that every shard takes about as long, from how long each test took on develop.
//   shard.mjs pick <suite directory> <i/n> <timings.json>    writes a Playwright test list to stdout
//   shard.mjs merge <results.xml>...                         writes timings.json to stdout
// Run it in e2e/.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const separator = ' › '

const unescape = (text) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, decimal, hex, name) =>
    name
      ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name]
      : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex, 16)),
  )

const merge = (files) => {
  const seconds = {}
  for (const file of files)
    for (const [, name, spec, time] of readFileSync(file, 'utf8').matchAll(
      /<testcase name="([^"]*)" classname="([^"]*)" time="([^"]*)"/g,
    ))
      seconds[unescape(spec) + separator + unescape(name)] = Number(time)
  return seconds
}

const collect = (suite) => {
  const listed = JSON.parse(
    execFileSync('node_modules/.bin/playwright', ['test', '-c', `${suite}/playwright.config.ts`, '--list', '--reporter=json'], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    }),
  )
  const tests = new Map()
  const visit = (node, titles) => {
    for (const spec of node.specs ?? [])
      for (const test of spec.tests) {
        const path = [...titles, spec.title]
        if (path.some((title) => title.includes('›'))) throw new Error(`Rename this test, its title holds the separator of a test list: "${path.join(' ')}"`)
        tests.set(`[${test.projectName}]${separator}${spec.file}${separator}${path.join(separator)}`, spec.file + separator + path.join(separator))
      }
    for (const child of node.suites ?? []) visit(child, [...titles, child.title])
  }
  for (const file of listed.suites) visit(file, [])
  return tests
}

const pick = (suite, shard, timingsFile) => {
  const [index, count] = shard.split('/').map(Number)
  const timings = existsSync(timingsFile) ? JSON.parse(readFileSync(timingsFile, 'utf8')) : {}
  const known = Object.values(timings).sort((a, b) => a - b)
  const typical = known[known.length >> 1] ?? 1
  const shards = Array.from({ length: count }, () => ({ seconds: 0, tests: [] }))
  const ordered = [...collect(suite)]
    .map(([test, key]) => ({ test, seconds: timings[key] ?? typical }))
    .sort((a, b) => b.seconds - a.seconds || (a.test < b.test ? -1 : 1))
  for (const { test, seconds } of ordered) {
    const lightest = shards.reduce((least, candidate) => (candidate.seconds < least.seconds ? candidate : least))
    lightest.seconds += seconds
    lightest.tests.push(test)
  }
  const chosen = shards[index - 1]
  console.error(`${chosen.tests.length} of ${ordered.length} tests, ${Math.round(chosen.seconds)} test seconds`)
  return chosen.tests
}

const [command, ...rest] = process.argv.slice(2)
process.stdout.write(command === 'merge' ? JSON.stringify(merge(rest)) : pick(...rest).join('\n') + '\n')
