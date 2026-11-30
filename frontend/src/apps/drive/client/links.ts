import { shallowRef } from 'vue'

import { randomId } from '@/platform/random-id'
import { useSession, type Session } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import {
  transport,
  TransportError,
  type RequestOutcome,
  type RequestScope,
} from '@/platform/transport'

import { api } from './generated'

export const LINK_CAP = 20
export const MAX_LINKS = 50
export const MAX_TAGS = 1000

const STORE_KEY = 'suite:drive-links'
const GUEST_NAME_KEY = 'suite:drive-guest-name'
const HEADER = 'X-Drive-Links'
const TOKEN = /^[A-Za-z0-9]{22}$/
const TICKET = /^(\d{1,10})\.[0-9a-f]{64}$/

export interface LinkEntry {
  target: string
  ticket?: string
  lastUsed: number
}

export interface LinkGroup {
  nodeIds: string[]
  scope: RequestScope
}

export interface ScopeOptions {
  returnsNodes?: boolean
  subject?: string
}

export interface LinkStore {
  partition(nodeIds?: readonly string[]): string
  invalidateAccess(): void
  seed(code: string, target: string): void
  unlock(code: string, ticket: string): void
  codeFor(node: string): string | undefined
  scope(nodeIds: readonly string[], options?: ScopeOptions): RequestScope
  scopeHeld(always?: readonly string[]): RequestScope
  group(nodeIds: readonly string[], always?: readonly string[]): LinkGroup[]
  linkFor(node: string): string | null
  guestName(): string | null
  setGuestName(name: string): void
  clear(): void
}

export class CredentialOverflowError extends TransportError<'DriveLinkLimit'> {
  constructor() {
    super({
      type: 'DriveLinkLimit',
      message: __('These items come from more than 20 share links. Select fewer and try again.'),
      status: 0,
    })
    this.name = 'CredentialOverflowError'
  }
}

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type LinkCheck = (
  target: string,
  headers: Readonly<Record<string, string>>,
) => Promise<RequestOutcome>

export interface LinkStoreOptions {
  storage: KeyValueStorage
  session: Session
  events?: EventTarget
  check?: LinkCheck
}

interface State {
  links: Map<string, LinkEntry>
  tags: Map<string, string>
}

interface Sent {
  code: string
  ticket?: string
}

interface Settlement {
  sent: Sent[]
  options: ScopeOptions
  generation: number
}

interface Persisted {
  links: Record<string, LinkEntry>
  tags: Array<[string, string]>
}

export function createLinkStore(options: LinkStoreOptions): LinkStore {
  const { storage, session, check } = options

  let memory: State = emptyState()
  let lastText: string | null = null
  let generation = 0
  const accessPartition = shallowRef(randomId())
  let lastAccess = ''
  let accessEpoch = randomId()
  const selections = new Map<string, { signature: string; token: string }>()
  function syncAccess(state: State): void {
    const access = JSON.stringify([
      [...state.links].map(([code, entry]) => [code, entry.target, entry.ticket]),
      [...state.tags],
    ])
    if (access !== lastAccess) {
      lastAccess = access
      accessPartition.value = randomId()
    }
  }

  function current(): State {
    const text = read(STORE_KEY)
    if (text !== lastText) {
      memory = parse(text)
      lastText = text
    }
    for (const entry of memory.links.values()) {
      const expires = Number(entry.ticket?.match(TICKET)?.[1] ?? 0)
      if (entry.ticket && expires * 1000 <= Date.now()) delete entry.ticket
    }
    syncAccess(memory)
    return memory
  }

  function update<Result>(change: (state: State) => Result): Result {
    const state = current()
    const result = change(state)
    const text = state.links.size ? JSON.stringify(serialize(state)) : null
    if (text !== lastText) {
      try {
        if (text === null) storage.removeItem(STORE_KEY)
        else storage.setItem(STORE_KEY, text)
        lastText = text
      } catch {}
    }
    syncAccess(state)
    return result
  }

  function read(key: string): string | null {
    try {
      return storage.getItem(key)
    } catch {
      return key === STORE_KEY ? lastText : null
    }
  }

  function forgetAll(): void {
    memory = emptyState()
    lastText = null
    generation += 1
    accessEpoch = randomId()
    selections.clear()
    accessPartition.value = randomId()
  }

  options.events?.addEventListener('storage', (event) => {
    if (!('key' in event) || !('newValue' in event)) return
    const { key, newValue } = event
    if ((key === STORE_KEY || key === null) && newValue === null) forgetAll()
  })

  function codeFor(state: State, node: string): string | undefined {
    const tagged = state.tags.get(node)
    if (tagged) return tagged
    let newest: string | undefined
    for (const [code, entry] of state.links) if (entry.target === node) newest = code
    return newest
  }

  function useLink(state: State, code: string): LinkEntry {
    const entry = state.links.get(code)!
    state.links.delete(code)
    entry.lastUsed = Date.now()
    state.links.set(code, entry)
    return entry
  }

  function tag(state: State, node: string, code: string): void {
    state.tags.delete(node)
    state.tags.set(node, code)
    for (const oldest of state.tags.keys()) {
      if (state.tags.size <= MAX_TAGS) break
      state.tags.delete(oldest)
    }
  }

  function forget(state: State, code: string): void {
    state.links.delete(code)
    for (const [node, tagged] of state.tags) if (tagged === code) state.tags.delete(node)
  }

  function codesFor(state: State, nodeIds: readonly string[]): Set<string> {
    const codes = new Set<string>()
    for (const node of nodeIds) {
      const code = codeFor(state, node)
      if (!code) continue
      codes.add(code)
      if (state.tags.has(node)) tag(state, node, code)
    }
    return codes
  }

  function send(state: State, codes: Iterable<string>): Sent[] {
    return [...codes].map((code) => {
      const entry = useLink(state, code)
      const expires = Number(entry.ticket?.match(TICKET)?.[1] ?? 0)
      if (entry.ticket && expires * 1000 > Date.now()) return { code, ticket: entry.ticket }
      delete entry.ticket
      return { code }
    })
  }

  function scopeFor(settlement: Settlement): RequestScope {
    if (!settlement.sent.length) return { headers: {} }
    return {
      headers: header(settlement.sent),
      settled: (outcome) => settle(settlement, outcome),
    }
  }

  function settle(settlement: Settlement, outcome: RequestOutcome): void {
    if (settlement.generation !== generation) return
    const [only, ...others] = settlement.sent
    if (only && !others.length) {
      update((state) => settleOne(state, only, settlement.options, outcome))
      return
    }
    if (outcome.ok || !check || !linkRefused(outcome.error)) return
    for (const sent of settlement.sent) {
      const target = current().links.get(sent.code)?.target
      if (!target) continue
      const recheck: Settlement = { sent: [sent], options: { subject: target }, generation }
      void check(target, header([sent])).then((result) => settle(recheck, result))
    }
  }

  function settleOne(state: State, sent: Sent, scope: ScopeOptions, outcome: RequestOutcome): void {
    const entry = state.links.get(sent.code)
    if (!entry) return
    if (outcome.ok) {
      if (!scope.returnsNodes) return
      for (const node of returnedNodes(outcome.output)) tag(state, node, sent.code)
      return
    }
    const { status, type } = outcome.error
    if (status === 410 || (status === 404 && scope.subject === entry.target)) {
      forget(state, sent.code)
    } else if (
      status === 401 &&
      type === 'DriveLocked' &&
      sent.ticket &&
      entry.ticket === sent.ticket
    ) {
      delete entry.ticket
    }
  }

  const store: LinkStore = {
    partition(nodeIds) {
      const state = current()
      void accessPartition.value
      const credentials = [...new Set(nodeIds ?? [])].flatMap((node) => {
        const mappedValue = codeFor(state, node)
        return mappedValue ? [mappedValue] : []
      })
      const selectedCodes = [...new Set(credentials)].sort()
      const signature = JSON.stringify([
        accessEpoch,
        selectedCodes.map((code) => [code, state.links.get(code)?.ticket]),
      ])
      let selected = selections.get(signature)
      if (!selected) {
        selected = { signature, token: randomId() }
        selections.set(signature, selected)
      }
      return selected.token
    },
    invalidateAccess() {
      accessEpoch = randomId()
      selections.clear()
      accessPartition.value = randomId()
    },
    seed(code, target) {
      if (!TOKEN.test(code) || !target) return
      update((state) => {
        state.links.set(code, { ...state.links.get(code), target, lastUsed: Date.now() })
        useLink(state, code)
        if (state.tags.has(target)) tag(state, target, code)
        while (state.links.size > MAX_LINKS) {
          let oldest: [string, number] | null = null
          for (const [key, entry] of state.links) {
            if (!oldest || entry.lastUsed < oldest[1]) oldest = [key, entry.lastUsed]
          }
          forget(state, oldest![0])
        }
      })
    },

    unlock(code, ticket) {
      if (!TICKET.test(ticket)) return
      update((state) => {
        if (state.links.has(code)) useLink(state, code).ticket = ticket
      })
    },

    codeFor(node) {
      return codeFor(current(), node)
    },

    scope(nodeIds, scopeOptions = {}) {
      const sent = update((state) => {
        const codes = codesFor(state, nodeIds)
        if (codes.size > LINK_CAP) throw new CredentialOverflowError()
        return send(state, codes)
      })
      return scopeFor({ sent, options: scopeOptions, generation })
    },

    scopeHeld(always = []) {
      const sent = update((state) => {
        const base = codesFor(state, always)
        if (base.size > LINK_CAP) throw new CredentialOverflowError()
        const others = [...state.links.keys()].filter((code) => !base.has(code))
        return send(state, [
          ...others.slice(Math.max(0, others.length - (LINK_CAP - base.size))),
          ...base,
        ])
      })
      return scopeFor({ sent, options: {}, generation })
    },

    group(nodeIds, always = []) {
      const groups = update((state) => {
        const base = codesFor(state, always)
        if (base.size > LINK_CAP) throw new CredentialOverflowError()
        const found: Array<{ nodeIds: string[]; codes: Set<string> }> = []
        interface CredentialGroup {
          nodeIds: string[]
          codes: Set<string>
        }
        let current: CredentialGroup = { nodeIds: [], codes: new Set(base) }
        for (const node of nodeIds) {
          const code = codeFor(state, node)
          if (code && !current.codes.has(code) && current.codes.size >= LINK_CAP) {
            found.push(current)
            current = { nodeIds: [], codes: new Set(base) }
          }
          current.nodeIds.push(node)
          if (code) current.codes.add(code)
        }
        if (current.nodeIds.length) found.push(current)
        return found.map((group) => ({ nodeIds: group.nodeIds, sent: send(state, group.codes) }))
      })
      return groups.map((group) => ({
        nodeIds: group.nodeIds,
        scope: scopeFor({ sent: group.sent, options: {}, generation }),
      }))
    },

    linkFor(node) {
      return codeFor(current(), node) ?? null
    },

    guestName() {
      if (session.status.value !== 'guest') return null
      return read(GUEST_NAME_KEY) || null
    },

    setGuestName(name) {
      try {
        if (name) storage.setItem(GUEST_NAME_KEY, name)
        else storage.removeItem(GUEST_NAME_KEY)
      } catch {}
    },

    clear() {
      forgetAll()
      try {
        storage.removeItem(STORE_KEY)
        storage.removeItem(GUEST_NAME_KEY)
      } catch {}
    },
  }
  session.onLogout(() => store.clear())
  return store
}

function header(sent: readonly Sent[]) {
  return {
    [HEADER]: sent.map(({ code, ticket }) => (ticket ? `${code}.${ticket}` : code)).join(','),
  }
}

function linkRefused(error: TransportError): boolean {
  return error.status === 410 || (error.status === 401 && error.type === 'DriveLocked')
}

function emptyState(): State {
  return { links: new Map(), tags: new Map() }
}

function parse(text: string | null): State {
  const state = emptyState()
  let saved: unknown
  try {
    saved = JSON.parse(text ?? 'null')
  } catch {
    return state
  }
  if (!isRecord(saved)) return state
  for (const [code, entry] of Object.entries(isRecord(saved.links) ? saved.links : {})) {
    if (TOKEN.test(code) && isLinkEntry(entry)) {
      const restored: LinkEntry = { target: entry.target, lastUsed: entry.lastUsed }
      if (entry.ticket !== undefined) restored.ticket = entry.ticket
      state.links.set(code, restored)
    }
  }
  for (const pair of Array.isArray(saved.tags) ? saved.tags : []) {
    if (!Array.isArray(pair) || pair.length !== 2) continue
    const [node, code] = pair
    if (typeof node === 'string' && node && typeof code === 'string' && state.links.has(code))
      state.tags.set(node, code)
  }
  return state
}

function isLinkEntry(value: unknown): value is LinkEntry {
  return (
    isRecord(value) &&
    typeof value.target === 'string' &&
    value.target !== '' &&
    typeof value.lastUsed === 'number' &&
    Number.isFinite(value.lastUsed) &&
    (value.ticket === undefined || (typeof value.ticket === 'string' && TICKET.test(value.ticket)))
  )
}

function serialize(state: State): Persisted {
  return { links: Object.fromEntries(state.links), tags: [...state.tags] }
}

function returnedNodes(output: unknown): string[] {
  if (!isRecord(output)) return []
  const rows = Array.isArray(output.rows) ? output.rows : [output]
  return rows.flatMap((row) => (isRecord(row) && typeof row.name === 'string' ? [row.name] : []))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function browserStorage(): KeyValueStorage {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch {}
  const memory = new Map<string, string>()
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => void memory.set(key, value),
    removeItem: (key) => void memory.delete(key),
  }
}

const checkLink: LinkCheck = (target, headers) =>
  transport.request(api.nodes.get, { node: target }, { headers }).then(
    (output): RequestOutcome => ({ ok: true, output }),
    (error: unknown): RequestOutcome =>
      error instanceof TransportError
        ? { ok: false, error }
        : {
            ok: false,
            error: new TransportError({ type: 'RequestError', message: String(error), status: 0 }),
          },
  )

export const driveLinks = createLinkStore({
  storage: browserStorage(),
  session: useSession(),
  events: typeof window === 'undefined' ? undefined : window,
  check: checkLink,
})
