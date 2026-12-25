import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const separator = ' › '

const unescape = (text) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, decimal, hex, name) =>
    name
      ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name]
      : String.fromCodePoint(decimal ? Number(decimal) : Number.parseInt(hex, 16)),
  )

const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})

const merge = (previousFile, ...files) => {
  const previous = read(previousFile)
  const seconds = { ...previous }
  for (const file of files)
    for (const [, name, spec, time] of readFileSync(file, 'utf8').matchAll(
      /<testcase name="([^"]*)" classname="([^"]*)" time="([^"]*)"/g,
    )) {
      const key = unescape(spec) + separator + unescape(name)
      seconds[key] = (Number(time) + (previous[key] ?? Number(time))) / 2
    }
  return seconds
}

const projects = (process.env.E2E_PROJECTS ?? '').split(' ').filter(Boolean).map((project) => `--project=${project}`)

const collect = (suite) => {
  const listed = JSON.parse(
    execFileSync('node_modules/.bin/playwright', ['test', '-c', `${suite}/playwright.config.ts`, '--list', '--reporter=json', ...projects], {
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
        tests.set(`[${test.projectName}]${separator}${spec.file}${separator}${path.join(separator)}`, `${spec.file}${separator}[${test.projectName}] ${path.join(separator)}`)
      }
    for (const child of node.suites ?? []) visit(child, [...titles, child.title])
  }
  for (const file of listed.suites) visit(file, [])
  return tests
}

const pick = (suite, shard, timingsFile) => {
  const [index, speeds] = shard.split('/')
  const timings = read(timingsFile)
  const known = Object.values(timings).sort((a, b) => a - b)
  const typical = known[known.length >> 1] ?? 5
  const shards = speeds.split(',').map((runner) => {
    const [speed, start] = runner.split('@').map(Number)
    return { seconds: 0, speed, start, tests: [] }
  })
  // affected.mjs says which tests the change can reach. A test that has no record always runs.
  const only = process.env.E2E_ONLY ? read(process.env.E2E_ONLY) : { all: true }
  const wanted = new Set(only.tests)
  const recorded = new Set(only.recorded)
  const ordered = [...collect(suite)]
    .filter(([test]) => only.all || wanted.has(test) || !recorded.has(test))
    .map(([test, key]) => ({ test, seconds: timings[key] ?? timings[test] ?? typical }))
    .sort((a, b) => b.seconds - a.seconds || (a.test < b.test ? -1 : 1))
  for (const { test, seconds } of ordered) {
    const after = (candidate) => candidate.start + (candidate.seconds + seconds) / candidate.speed
    const lightest = shards.reduce((least, candidate) => (after(candidate) < after(least) ? candidate : least))
    lightest.seconds += seconds
    lightest.tests.push(test)
  }
  const chosen = shards[index - 1]
  console.error(`${chosen.tests.length} of ${ordered.length} tests, ${Math.round(chosen.seconds)} test seconds`)
  return chosen.tests
}

const [command, ...rest] = process.argv.slice(2)
process.stdout.write(command === 'merge' ? JSON.stringify(merge(...rest)) : pick(...rest).join('\n') + '\n')
