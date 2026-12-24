import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const areas = ['frontend', 'every_unit', 'backend', 'mail', 'unified', 'files', 'drive', 'meet', 'realtime', 'sfu', 'recorder']
const flags = join(mkdtempSync(join(tmpdir(), 'plan-')), 'flags')
execFileSync('bash', [join(import.meta.dirname, 'changed.sh'), ...areas], { env: { ...process.env, GITHUB_OUTPUT: flags } })
const changed = Object.fromEntries(
  readFileSync(flags, 'utf8').trim().split('\n').map((line) => [line.split('=')[0], line.endsWith('=1')]),
)
const servers = changed.realtime || changed.sfu || changed.recorder

const serverFlags = Object.fromEntries(['realtime', 'sfu', 'recorder'].map((server) => [server, changed[server] ? '1' : '']))

const secondsOnArm = {
  ...(changed.unified && { unified: changed.files ? 230 : 60 }),
  ...(changed.drive && { drive: 165 }),
  ...(changed.meet && { meet: 285 }),
}
const testsAtOnce = 2.5
const arm = { start: 0, unified: 1, drive: 1 }
const x64 = { start: 0, unified: 0.75, drive: 0.75, meet: 0.75 }
const box = { start: 17, unified: 1.2, drive: 1.2, meet: 1.2 }
const hosted = { ...arm, meet: x64.meet }

const share = (slots) => {
  const suites = Object.keys(secondsOnArm)
  let best = { seconds: Infinity, chosen: [] }
  const visit = (chosen) => {
    if (chosen.length < slots.length) {
      for (const suite of suites) if (slots[chosen.length][suite]) visit([...chosen, suite])
      return
    }
    const seconds = Math.max(
      ...suites.map((suite) => {
        const runners = slots.filter((_, index) => chosen[index] === suite)
        const speed = runners.reduce((sum, runner) => sum + runner[suite], 0)
        return (secondsOnArm[suite] + runners.reduce((sum, runner) => sum + runner[suite] * runner.start, 0)) / speed
      }),
    )
    if (seconds < best.seconds) best = { seconds, chosen }
  }
  if (suites.length) visit([])
  const roles = best.chosen.map((suite, index) => {
    const sharing = slots.map((_, other) => other).filter((other) => best.chosen[other] === suite)
    return {
      role: 'e2e',
      suite,
      projects: suite === 'unified' && !changed.files ? 'shell home' : '',
      shard: `${sharing.indexOf(index) + 1}/${sharing.map((other) => `${slots[other][suite]}@${slots[other].start * testsAtOnce}`).join(',')}`,
    }
  })
  return { seconds: best.seconds, roles }
}

const output = (values) => {
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}\n`
    process.stdout.write(line)
    appendFileSync(process.env.GITHUB_OUTPUT, line)
  }
}

const slot = (index) => {
  const slots = [
    { speed: arm },
    { speed: arm },
    { speed: x64 },
    { speed: x64, role: servers && 'servers' },
    { speed: box, role: changed.mail && 'mail' },
    { speed: box, role: changed.backend && 'backend' },
  ]
  if (slots[index].role) return output({ role: slots[index].role, shard: '1/1', ...serverFlags })
  const free = slots.filter(({ role }) => !role)
  const role = share(free.map(({ speed }) => speed)).roles[free.indexOf(slots[index])]
  output({ ...role, build: role && index === 0 ? '1' : '' })
}

const fork = () => {
  const jobs = [
    ...(servers ? [{ name: 'Node servers', runner: 'ubuntu-26.04', role: 'servers', ...serverFlags }] : []),
    ...(changed.mail ? [{ name: 'Mail and Calendar', runner: 'ubuntu-26.04-arm', role: 'mail' }] : []),
    ...(changed.backend
      ? ['1/2', '2/2'].map((shard) => ({ name: `Backend ${shard}`, runner: 'ubuntu-26.04-arm', role: 'backend', shard }))
      : []),
  ]
  const unit = changed.frontend || changed.every_unit
  const planAndFrontend = 2
  const most = 8 + (changed.drive ? 1 : 0) + (changed.meet ? 2 : 0) - planAndFrontend - (unit ? 1 : 0) - jobs.length
  let shared = { roles: [] }
  for (let count = Object.keys(secondsOnArm).length; count > 0 && count <= most; count++) {
    shared = share(Array(count).fill(hosted))
    if (shared.seconds < 60) break
  }
  shared.roles.forEach((role, index) =>
    jobs.push({
      name: `E2E ${role.suite} ${role.shard.split('/')[0]}/${role.shard.split(',').length}`,
      runner: role.suite === 'meet' ? 'ubuntu-26.04' : 'ubuntu-26.04-arm',
      ...role,
      build: index === 0 ? '1' : '',
    }),
  )
  output({ unit: unit ? '1' : '', tests: jobs })
}

const [command, index] = process.argv.slice(2)
if (command === 'fork') fork()
else slot(Number(index))
