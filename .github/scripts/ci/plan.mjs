import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const areas = ['frontend', 'every_unit', 'backend', 'mail', 'unified', 'files', 'drive', 'meet']
const flags = join(mkdtempSync(join(tmpdir(), 'plan-')), 'flags')
execFileSync('bash', [join(import.meta.dirname, 'changed.sh'), ...areas], { env: { ...process.env, GITHUB_OUTPUT: flags } })
const changed = Object.fromEntries(
  readFileSync(flags, 'utf8').trim().split('\n').map((line) => [line.split('=')[0], line.endsWith('=1')]),
)

const testsAtOnce = 2.5
const e2e = ['unified', 'drive', 'meet']
const secondsOnArm = {
  ...(changed.unified && { unified: changed.files ? 230 : 60 }),
  ...(changed.drive && { drive: 165 }),
  ...(changed.meet && { meet: 120 }),
  ...((changed.frontend || changed.every_unit) && { unit: 100 }),
  ...(changed.backend && { backend: 200 }),
  ...(changed.mail && { mail: 60 }),
}
const most = { unit: 2, mail: 1 }
const speeds = {
  builder: { unified: 1, drive: 1 },
  arm: { unified: 1, drive: 1, unit: 1, backend: 1, mail: 1 },
  x64: { unified: 0.75, drive: 0.75, meet: 0.75 },
  box: { unified: 1.8, drive: 1.6, meet: 2, unit: 2, backend: 3.2, mail: 1.3 },
}
const starts = {
  builder: { unified: 57, drive: 57 },
  arm: { unified: 52, drive: 52, unit: 22, backend: 45, mail: 30 },
  x64: { unified: 52, drive: 52, meet: 52 },
  box: { unified: 62, drive: 62, meet: 62, unit: 38, backend: 55, mail: 40 },
}
const kindFor = (role) => (role === 'meet' ? 'x64' : 'arm')

const finish = (role, kinds) => {
  if (e2e.includes(role)) {
    const speed = kinds.reduce((sum, kind) => sum + speeds[kind][role], 0)
    return (secondsOnArm[role] + kinds.reduce((sum, kind) => sum + speeds[kind][role] * starts[kind][role], 0)) / speed
  }
  return Math.max(...kinds.map((kind) => starts[kind][role] + secondsOnArm[role] / kinds.length / speeds[kind][role]))
}

const share = (slots) => {
  const roles = Object.keys(secondsOnArm)
  const options = [...roles, null]
  let best = { end: Infinity, total: Infinity, chosen: [] }
  const visit = (chosen) => {
    if (chosen.length < slots.length) {
      const kind = slots[chosen.length]
      const same = kind === slots[chosen.length - 1] ? options.indexOf(chosen.at(-1)) : 0
      for (const role of options.slice(same))
        if (role === null || kind === 'any' || speeds[kind][role]) visit([...chosen, role])
      return
    }
    const ends = roles.map((role) => {
      const kinds = slots.filter((_, index) => chosen[index] === role).map((kind) => (kind === 'any' ? kindFor(role) : kind))
      return kinds.length === 0 || kinds.length > (most[role] ?? Infinity) ? Infinity : finish(role, kinds)
    })
    const end = Math.max(...ends)
    const total = ends.reduce((sum, one) => sum + one, 0)
    if (end < best.end || (end === best.end && total < best.total)) best = { end, total, chosen }
  }
  visit([])
  return best
}

const names = {
  unified: 'Unified Frontend E2E',
  drive: 'Drive E2E',
  meet: 'Meet E2E',
  unit: 'Frontend tests',
  backend: 'Backend tests',
  mail: 'Mail and Calendar tests',
}
const runners = { builder: 'ubuntu-26.04-arm', arm: 'ubuntu-26.04-arm', x64: 'ubuntu-26.04', box: 'suite-e2e-drive' }
const fork = process.env.HOSTED === '1'

const describe = (slots, chosen) =>
  chosen.flatMap((role, index) => {
    if (role === null) return []
    const sharing = chosen.flatMap((other, position) => (other === role ? [position] : []))
    const kinds = sharing.map((position) => (slots[position] === 'any' ? kindFor(role) : slots[position]))
    const first = Math.min(...kinds.map((kind) => starts[kind][role]))
    const number = sharing.indexOf(index) + 1
    return {
      name: names[role] + (sharing.length > 1 ? ` ${number}` : ''),
      runner: runners[slots[index] === 'any' ? kindFor(role) : slots[index]],
      role: e2e.includes(role) ? 'e2e' : role,
      suite: role,
      shard: e2e.includes(role)
        ? `${number}/${kinds.map((kind) => `${speeds[kind][role]}@${(starts[kind][role] - first) * testsAtOnce}`).join(',')}`
        : `${number}/${sharing.length}`,
      projects: role === 'meet' ? 'chromium' : role === 'unified' && !changed.files ? 'shell home' : '',
      build: !fork && index === chosen.findIndex((other) => e2e.includes(other)) ? '1' : '',
      every_unit: changed.every_unit ? '1' : '',
    }
  })

const branchSlots = ['builder', 'x64', 'x64', 'x64', 'box', 'box', 'box']

const forkSlots = () => {
  const planAndChecks = 2
  const count = 8 + (changed.drive ? 1 : 0) + (changed.meet ? 2 : 0) - planAndChecks
  for (let used = Object.keys(secondsOnArm).length; used < count; used++) {
    const slots = Array(used).fill('any')
    if (share(slots).end < 105) return slots
  }
  return Array(count).fill('any')
}

const slots = Object.keys(secondsOnArm).length === 0 ? [] : fork ? forkSlots() : branchSlots
const tests = `tests=${JSON.stringify(describe(slots, share(slots).chosen))}\n`
process.stdout.write(tests)
appendFileSync(process.env.GITHUB_OUTPUT, tests)
