import { computed, reactive, readonly, ref, shallowRef, toValue, type MaybeRefOrGetter } from 'vue'

import { client } from '@/api'
import {
  endOfDayStamp,
  isExpired,
  NEW_LINK,
  nodeGrants,
  principalKind,
  PUBLIC,
  type DriveGrant,
  type GrantList,
  type GrantPatch,
  type GrantWrite,
} from '@/apps/drive/client/grants'
import { driveLinks } from '@/apps/drive/client/links'
import {
  canManage as canManageNode,
  DRIVE_ROLES,
  type DriveNode,
  type DrivePerson,
  type DriveRoots,
} from '@/apps/drive/client/types'
import type { ImperativeClient } from '@/platform/server-state/types'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { locationOf } from '../../internal/locations'
import { readShare, type ShareReads } from './opening'
import {
  organizationLabel,
  principalLabel,
  remainingAccess,
  roleAfter,
  shareSections,
  type GrantChange,
  type LocalRow,
} from './shareModel'

export type RowKey = string
export const PICKER: RowKey = 'picker'
export const NEW_LINK_ROW: RowKey = 'new-link'
export const UNDO_ROW: RowKey = 'undo'

export interface ShareOptions {
  client?: ImperativeClient
  me?: string
  confirmLoss?: (after: number) => Promise<boolean>
  roots?: MaybeRefOrGetter<DriveRoots | null>
  workspace?: MaybeRefOrGetter<string>
  placeTitle?: (node: { name: string; title: string }) => string
  known?: DriveNode
  reads?: ShareReads
}

export function useShare(nodeId: string, options: ShareOptions = {}) {
  const placeTitle = options.placeTitle ?? ((node: { title: string }) => node.title)
  const requester = options.client ?? client
  const grants = nodeGrants(nodeId, requester)
  const node = shallowRef<DriveNode | null>(options.known ?? null)
  const list = shallowRef<GrantList | null>(null)
  const loadError = ref('')
  const errors = reactive(new Map<RowKey, string>())
  const pending = reactive(new Set<RowKey>())
  const notice = ref('')
  const removed = shallowRef<{ principal: string; write: GrantWrite } | null>(null)
  const changed = ref(false)
  const names = reactive(new Map<string, string>())

  const canManage = computed(() => canManageNode(node.value))
  const named = computed<GrantList | null>(
    () =>
      list.value && {
        ...list.value,
        inherited: list.value.inherited.map((entry) => ({
          ...entry,
          source_title: placeTitle({ name: entry.source_node, title: entry.source_title }),
        })),
        access: list.value.access.map((entry) => ({
          ...entry,
          source_title:
            entry.source_node &&
            placeTitle({ name: entry.source_node, title: entry.source_title ?? '' }),
        })),
      },
  )
  const sections = computed(() =>
    named.value && node.value ? shareSections(named.value, node.value.kind) : null,
  )
  const titles = computed(
    () =>
      new Map(
        (named.value?.inherited ?? []).map((entry) => [entry.source_node, entry.source_title]),
      ),
  )

  async function readBoth(read: number): Promise<[DriveNode, GrantList | null]> {
    const started =
      read === 1 && options.reads ? options.reads : readShare(nodeId, node.value, requester)
    return [await started.node, await started.list]
  }

  let reads = 0
  let reading: Promise<void> = Promise.resolve()
  function load(): Promise<void> {
    reading = refresh()
    return reading
  }
  async function refresh() {
    const read = ++reads
    try {
      const [fresh, freshList] = await readBoth(read)
      if (read !== reads) return
      node.value = fresh
      list.value = freshList
      for (const person of peopleIn(freshList)) names.set(person.id, person.full_name)
      loadError.value = ''
    } catch (error) {
      if (read !== reads) return
      const lostAccess = changed.value && isRefusal(error)
      loadError.value = lostAccess
        ? __('You no longer have access to this item.')
        : messageOf(error, __('Could not load who has access.'))
      if (lostAccess) driveLinks.invalidateAccess()
    }
  }

  async function write<T>(
    key: RowKey,
    run: () => Promise<T>,
    fail?: (message: string) => void,
  ): Promise<T | undefined> {
    pending.add(key)
    if (!fail) errors.delete(key)
    notice.value = ''
    removed.value = null
    errors.delete(UNDO_ROW)
    try {
      const answer = await run()
      changed.value = true
      return answer
    } catch (error) {
      const message = messageOf(error, 'Could not save this change.')
      if (fail) fail(message)
      else errors.set(key, message)
      return undefined
    } finally {
      await load()
      pending.delete(key)
    }
  }

  async function mayChange(change: GrantChange): Promise<boolean> {
    const { me, confirmLoss } = options
    if (!me || !confirmLoss) return true
    const kind = principalKind(change.principal)
    if (kind === 'link' || kind === 'public' || (kind === 'user' && change.principal !== me))
      return true
    const inMyRoot = !!node.value && locationOf(node.value, toValue(options.roots)) === 'personal'
    if (inMyRoot && change.role !== null && (kind === 'general' || kind === 'group')) return true
    const explanation = await grants.explain(me).catch(() => null)
    if (!explanation) return true
    if (explanation.source === 'system') return true
    const after = roleAfter(explanation, nodeId, change, me)
    if (after >= explanation.role) return true
    return confirmLoss(after)
  }

  async function change<T>(
    key: RowKey,
    next: GrantChange,
    run: () => Promise<T>,
    fail?: (message: string) => void,
  ): Promise<T | undefined> {
    pending.add(key)
    if (await mayChange(next)) return write(key, run, fail)
    pending.delete(key)
    return undefined
  }

  const label = (principal: string) => principalLabel(principal, names, toValue(options.workspace))

  const keep = (grant: DriveGrant | undefined): Pick<GrantWrite, 'expires_on'> =>
    grant ? { expires_on: isExpired(grant) ? null : grant.expires_on } : {}
  const localGrant = (principal: string) =>
    list.value?.grants.find((grant) => grant.principal === principal)
  const rewrite = (row: LocalRow, patch: GrantPatch) =>
    row.kind === 'link' && row.grant.name
      ? grants.patch(row.grant.name, patch)
      : grants.put(row.grant.principal, patch)

  const setGeneral = (principal: string, role: number | null) =>
    change(principal, { principal, role }, async () => {
      if (role === null) await grants.remove(principal)
      else await grants.put(principal, { role, ...keep(localGrant(principal)) })
    })

  return {
    node,
    sections,
    loadError,
    errors,
    notice,
    changed: readonly(changed),
    canManage,
    load,
    label,
    organization: computed(() => organizationLabel(toValue(options.workspace))),
    isPending: (key: RowKey) => pending.has(key),
    rememberName(email: string, name: string | null) {
      if (name) names.set(email, name)
    },

    setRole: (row: LocalRow, role: number) =>
      change(row.grant.principal, { principal: row.grant.principal, role }, () =>
        rewrite(row, { role, ...keep(row.grant) }),
      ),

    async remove(row: LocalRow, below = false) {
      const principal = row.grant.principal
      const outcome = await change(principal, { principal, role: null }, async () => ({
        count:
          row.kind === 'link' && row.grant.name
            ? await grants.removeGrant(row.grant.name)
            : await grants.remove(principal, below),
      }))
      if (!outcome) return
      const inside = below && outcome.count ? outcome.count - 1 : 0
      const insideText = inside
        ? `Removed from ${inside} ${inside === 1 ? 'item' : 'items'} inside. `
        : ''
      let remaining: string | null = null
      if (row.kind !== 'link' && canManage.value && !row.denied) {
        const explanation = await grants.explain(principal).catch(() => null)
        remaining =
          explanation &&
          remainingAccess(label(principal), principal, explanation, titles.value, label)
      }
      const undoable = !below && row.kind !== 'link' && !row.expired && !row.denied
      if (undoable) {
        const restored: GrantWrite = { role: row.grant.role, ...keep(row.grant) }
        if (row.kind === 'user') restored.notify = false
        removed.value = { principal, write: restored }
      }
      const removedText = undoable ? `${__('Removed {0}.', [label(principal)])} ` : ''
      notice.value = `${removedText}${insideText}${remaining ?? ''}`.trim()
    },

    canUndo: computed(() => removed.value !== null),
    async undoRemove() {
      const last = removed.value
      if (!last) return undefined
      const shown = notice.value
      const restored = await write(UNDO_ROW, () => grants.put(last.principal, last.write))
      if (!restored && !removed.value) {
        removed.value = last
        notice.value = shown
      }
      return restored
    },

    deny: (principal: string) =>
      change(principal, { principal, role: 0 }, () => grants.put(principal, { role: 0 })),
    allowAgain: (row: LocalRow) =>
      write(row.grant.principal, () => grants.remove(row.grant.principal)),

    setGeneral,

    setPublic(enabled: boolean) {
      return setGeneral(PUBLIC, enabled ? DRIVE_ROLES.read : null)
    },

    async add(
      principals: readonly string[],
      role: number,
      notify: boolean,
      invites: readonly string[] = [],
    ): Promise<string[]> {
      pending.add(PICKER)
      try {
        await reading
        errors.delete(PICKER)
        const lines: string[] = []
        const fail = (principal: string) => (message: string) => {
          const several = principals.length + invites.length > 1
          lines.push(several ? `${label(principal)}: ${message}` : message)
          errors.set(PICKER, lines.join('\n'))
        }
        const left: string[] = []
        for (const principal of principals) {
          const added = await change(
            PICKER,
            { principal, role },
            () => {
              const body: Parameters<typeof grants.put>[1] = {
                role,
                ...keep(localGrant(principal)),
              }
              if (principalKind(principal) === 'user') body.notify = notify
              return grants.put(principal, body)
            },
            fail(principal),
          )
          if (!added) left.push(principal)
        }
        for (const email of invites) {
          const sent = await write(
            PICKER,
            () => grants.put(NEW_LINK, { role, send_to: email }),
            fail(email),
          )
          if (!sent) left.push(email)
        }
        return left
      } finally {
        pending.delete(PICKER)
      }
    },

    async newLink(link: GrantPatch = { role: DRIVE_ROLES.read }): Promise<string | undefined> {
      const written = await write(NEW_LINK_ROW, () => grants.put(NEW_LINK, link))
      return written?.url
    },

    setPassword: (row: LocalRow, password: string | null) =>
      write(row.grant.principal, () =>
        rewrite(row, { role: row.grant.role, ...keep(row.grant), password }),
      ),

    setExpiry: (row: LocalRow, date: string | null) =>
      write(row.grant.principal, () =>
        rewrite(row, { role: row.grant.role, expires_on: date ? endOfDayStamp(date) : null }),
      ),

    async rotate(row: LocalRow): Promise<string | undefined> {
      const name = row.grant.name
      if (!name) return undefined
      const written = await write(row.grant.principal, () => grants.rotate(name))
      return written?.url
    },
  }
}

export type ShareState = ReturnType<typeof useShare>

function peopleIn(list: GrantList | null): DrivePerson[] {
  if (!list) return []
  const rows = [...list.grants, ...list.inherited.map((entry) => entry.grant)]
  return [
    ...(list.owner ? [list.owner] : []),
    ...rows.flatMap((grant) => (grant.person ? [grant.person] : [])),
  ]
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isRefusal(error: unknown): boolean {
  return error instanceof TransportError && [403, 404, 410].includes(error.status)
}
