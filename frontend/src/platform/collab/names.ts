import { shallowRef } from 'vue'

import { api, client } from '@/api'
import { translate as __ } from '@/platform/translation'

export interface Person {
  name: string
  email: string
  full_name: string
  user_image: string | null
}

type FindPerson = (user: string) => Promise<Person[]>

const READABLE_IDS = new Set(['Administrator', 'Guest'])
const REFRESH_MS = 60_000

function samePerson(a: Person | undefined, b: Person) {
  return a?.full_name === b.full_name && a.email === b.email && a.user_image === b.user_image
}

export function createPeople(find: FindPerson) {
  const known = new Map<string, Person>()
  const version = shallowRef(0)
  const lookups = new Map<string, Promise<void>>()
  const pending = new Set<string>()
  const fetchedAt = new Map<string, number>()
  const settled = new Set<string>()

  function remember(people: Person[]) {
    const now = Date.now()
    let changed = false
    for (const person of people) {
      fetchedAt.set(person.name, now)
      if (!samePerson(known.get(person.name), person)) {
        known.set(person.name, person)
        changed = true
      }
    }

    if (changed) {
      version.value++
    }
  }

  function getUser(name: string) {
    void version.value
    return known.get(name)
  }

  function isStale(user: string) {
    const at = fetchedAt.get(user)
    return at !== undefined && Date.now() - at >= REFRESH_MS
  }

  async function fetchPerson(user: string) {
    pending.add(user)
    const found = await find(user).catch(() => null)
    pending.delete(user)
    fetchedAt.set(user, Date.now())
    const firstAnswer = !settled.has(user)
    settled.add(user)
    remember(found ?? [])
    if (firstAnswer) {
      version.value++
    }
  }

  function lookUp(user: string): Promise<void> {
    let lookup = lookups.get(user)
    if (!lookup || (!pending.has(user) && isStale(user))) {
      lookup = fetchPerson(user)
      lookups.set(user, lookup)
    }

    return lookup
  }

  function fullName(user: string): string {
    const found = getUser(user)
    if (!found || isStale(user)) {
      void lookUp(user)
    }

    if (found?.full_name) return found.full_name
    if (READABLE_IDS.has(user)) return user
    return found || settled.has(user) ? __('Unknown') : ''
  }

  return { remember, getUser, lookUp, fullName }
}

async function findPerson(user: string): Promise<Person[]> {
  const page = await client.query(api.suite.people.list, { q: user.trim() })
  return page.rows.flatMap((row) =>
    row.kind === 'user'
      ? [
          {
            name: row.name,
            email: row.email,
            full_name: row.full_name ?? '',
            user_image: row.user_image,
          },
        ]
      : [],
  )
}

export const people = createPeople(findPerson)
export const { fullName, lookUp, getUser } = people
