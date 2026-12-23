import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPeople, type Person } from '@/platform/collab/names'

function person(name: string, fullName: string): Person {
  return { name, email: `${name}@example.com`, full_name: fullName, user_image: null }
}

function directory(names: string[]) {
  let current = 0
  const find = vi.fn(async (user: string) => {
    const fullName = names[Math.min(current, names.length - 1)]
    current++
    return [person(user, fullName)]
  })
  return find
}

async function settle() {
  await vi.advanceTimersByTimeAsync(0)
}

describe('people names', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-23T10:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows a name the person changed while the file stays open', async () => {
    const find = directory(['Asha Old', 'Asha New'])
    const people = createPeople(find)

    people.fullName('u1')
    await settle()
    expect(people.fullName('u1')).toBe('Asha Old')

    await vi.advanceTimersByTimeAsync(61_000)
    people.fullName('u1')
    await settle()

    expect(people.fullName('u1')).toBe('Asha New')
  })

  it('looks a person up once however often their name is read within a minute', async () => {
    const find = directory(['Asha'])
    const people = createPeople(find)

    for (let read = 0; read < 50; read++) {
      people.fullName('u1')
      await vi.advanceTimersByTimeAsync(1_000)
    }

    expect(find).toHaveBeenCalledTimes(1)
  })

  it('refreshes a person at most once a minute while reads keep coming', async () => {
    const find = directory(['Asha'])
    const people = createPeople(find)

    for (let read = 0; read < 180; read++) {
      people.fullName('u1')
      people.fullName('u1')
      await vi.advanceTimersByTimeAsync(1_000)
    }

    expect(find).toHaveBeenCalledTimes(3)
  })

  it('keeps the known name while the refresh is on its way or fails', async () => {
    let fail = false
    const find = vi.fn(async (user: string) => {
      if (fail) throw new Error('offline')
      return [person(user, 'Asha')]
    })
    const people = createPeople(find)

    people.fullName('u1')
    await settle()
    fail = true
    await vi.advanceTimersByTimeAsync(61_000)

    expect(people.fullName('u1')).toBe('Asha')
    await settle()
    expect(people.fullName('u1')).toBe('Asha')
  })

  it('answers a waiting lookUp with the fresh name after the minute', async () => {
    const find = directory(['Asha Old', 'Asha New'])
    const people = createPeople(find)

    await people.lookUp('u1')
    expect(people.getUser('u1')?.full_name).toBe('Asha Old')

    await vi.advanceTimersByTimeAsync(61_000)
    await people.lookUp('u1')

    expect(people.getUser('u1')?.full_name).toBe('Asha New')
  })
})
