/// <reference types="node" />

import { describe, it } from 'vitest'

import { runFuzz } from './test-fuzz'
import type { Tab } from './test-tabs'
import { createUndo, type Undo } from './undo'

const SEEDS = Number(process.env.SHEETS_FUZZ ?? 3)
const ONLY = Number(process.env.SHEETS_FUZZ_SEED ?? 0)

async function run(seed: number) {
  const undos = new Map<Tab, Undo>()
  await runFuzz(seed, 40, {
    setup: (t) => undos.set(t, createUndo({ doc: t.doc, glue: t.glue })),
    async act(t, r) {
      if (r.next() >= 0.33) return false
      const u = undos.get(t)!
      await (r.int(3) ? u.undo() : u.redo())
      return true
    },
  })
}

describe('fuzz: three tabs converge with undo and redo', () => {
  it(`${ONLY ? `seed ${ONLY}` : `${SEEDS} random runs`}`, { timeout: 600_000 }, async () => {
    if (ONLY) return run(ONLY)
    for (let seed = 1; seed <= SEEDS; seed++) await run(seed)
  })
})
