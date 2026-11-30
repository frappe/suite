/// <reference types="node" />

import { describe, it } from 'vitest'

import { runFuzz } from './test-fuzz'

const SEEDS = Number(process.env.SHEETS_FUZZ ?? 3)
const ONLY = Number(process.env.SHEETS_FUZZ_SEED ?? 0)

describe('fuzz: three tabs converge', () => {
  it(`${ONLY ? `seed ${ONLY}` : `${SEEDS} random runs`}`, { timeout: 600_000 }, async () => {
    if (ONLY) return runFuzz(ONLY, 30)
    for (let seed = 1; seed <= SEEDS; seed++) await runFuzz(seed, 30)
  })
})
