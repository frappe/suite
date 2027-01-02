import { computed, onScopeDispose, ref, shallowRef } from 'vue'

import { client as apiClient, api as suiteApi, type InputOf } from '@/api'
import { randomId } from '@/platform/random-id'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { canEncryptCalls, createCallEncryption, type CallEncryption } from './callEncryption'
import type { ChatAccess } from './chat'
import type { CallRoute } from './route'
import { loadSdk, type MediaGrant, type MediaSnapshot, type MeetingSession } from './sdk'
import { CallTelemetry, errorCodeOf } from './telemetry'

interface Admission {
  chat?: ChatAccess
  status: 'joined' | 'waiting' | 'conflict' | 'route_changed' | 'denied'
  route?: CallRoute
  grant?: MediaGrant
  signaling_url?: string
  conflict?: string
  guest_id?: string
  guest_session_token?: string
}

interface CallStatus {
  chat?: ChatAccess
  status: 'joined' | 'waiting' | 'approved' | 'denied' | 'removed' | 'ended' | 'attachment_replaced'
  route?: CallRoute
  role?: 'host' | 'cohost' | 'member'
  mute?: string
  waiting?: { user_id: string; full_name: string; is_guest: boolean }[]
  participants?: Record<string, string>
  chatAvatars?: Record<string, string>
  keys_revision?: number
  next_call_encrypted?: boolean
}

export type HostAction =
  | 'admit'
  | 'admit_all'
  | 'deny'
  | 'mute'
  | 'remove'
  | 'ban'
  | 'cohost'
  | 'end'

const messages = () => ({
  removed: __('You were removed from the meeting.'),
  authority_closed: __('You were removed from the meeting.'),
  banned: __('You can’t join this meeting.'),
  session_ended: __('The meeting ended.'),
  room_ended: __('The meeting ended.'),
  attachment_replaced: __('Meeting moved to another device.'),
  turn_unavailable: __('The media relay is unavailable.'),
  authority_expired: __('Your meeting access expired.'),
  identity_in_use: __('This account is already connected to the meeting.'),
  replacement_unavailable: __('The previous connection is still closing. Try again.'),
  room_full: __('This meeting is full.'),
  room_busy: __('The meeting is busy. Try again.'),
  encryption_unsupported: __('Update your browser to join this end-to-end encrypted meeting.'),
})

export function useConnection(
  meetingId: string,
  loading: Promise<CallRoute>,
  reloadRoute: () => void,
  onRestart: (tracks: MediaSnapshot['localTracks']) => void,
) {
  const session = useSession()

  const route = shallowRef<CallRoute>({
    call: null,
    end_to_end_encrypted: false,
    e2ee_pending: false,
    transport: 'direct-or-relay',
    recording: false,
    transcription: false,
    captions: false,
  })
  const routeLoaded = loading.then((loaded) => {
    route.value = loaded
    void loadSdk().then(
      (loadedSdk) => (sdk.value ??= loadedSdk),
      () => undefined,
    )
  })
  const sdk = shallowRef<Awaited<ReturnType<typeof loadSdk>>>()
  const client = shallowRef<MeetingSession>()
  const snapshot = shallowRef<MediaSnapshot>()
  const encryption = shallowRef<CallEncryption>()
  const callState = shallowRef<CallStatus>()
  const chatAccess = shallowRef<ChatAccess>()
  const state = ref<'preview' | 'connecting' | 'waiting' | 'joined' | 'conflict' | 'closed'>(
    'preview',
  )
  const error = ref('')
  const closeCode = ref('')
  const guestName = ref('')
  const storageKey = `meet-connection:${meetingId}`
  const telemetry = new CallTelemetry(() => ({
    meetingId,
    callId: route.value.call,
    transport: route.value.transport,
  }))
  const connectionId = ref(sessionStorage.getItem(storageKey) || randomId())
  const guestKey = `${storageKey}:guest`
  const endedMuteKey = `${storageKey}:ended-mute`
  let conflict: string | undefined
  let guestProof: { guest_id: string; guest_session_token: string } | undefined
  try {
    if (session.status.value !== 'authenticated')
      guestProof = JSON.parse(sessionStorage.getItem(guestKey) ?? 'null') ?? undefined
  } catch {
    sessionStorage.removeItem(guestKey)
  }
  let participantId = ''
  let disposed = false
  let epoch = 0
  let muteCommand = sessionStorage.getItem(endedMuteKey) ?? undefined
  const WAITING_POLL_MS = 2000
  const JOINED_POLL_MS = 5000
  const ENCRYPTION_WAIT_MS = 5000
  const RESTART_RETRIES = 30
  const JOIN_RETRIES = 3
  const basePollDelay = () => (state.value === 'waiting' ? WAITING_POLL_MS : JOINED_POLL_MS)
  const safeLeaveClient = () => {
    closeEncryption()
    return Promise.resolve()
      .then(() => client.value?.leave())
      .catch(() => undefined)
  }
  let poll: ReturnType<typeof setTimeout> | undefined
  let pollDelay = JOINED_POLL_MS
  let unsubscribe: (() => void) | undefined
  const callParams = () => ({
    meeting_id: meetingId,
    call_id: route.value.call,
    connection_id: connectionId.value,
    ...guestProof,
  })
  function chatParams() {
    const params = callParams()
    if (state.value === 'joined' && params.call_id) return { ...params, call_id: params.call_id }
  }

  const api = async <T>(
    action: 'enter' | 'renew' | 'status' | 'leave' | 'control',
    params: Partial<InputOf<typeof suiteApi.meet.media.enter>> = {},
  ) =>
    // SAFETY: The generated media RPC outputs share an open object type. Callers select the matching handler response.
    (await apiClient.mutation(
      suiteApi.meet.media[action],
      { ...callParams(), ...params },
      {
        silent: true,
        signal: action === 'renew' || action === 'status' ? AbortSignal.timeout(8000) : undefined,
      },
    )) as T

  function describeError(cause: unknown) {
    const errorCode = errorCodeOf(cause)
    return (
      Object.entries(messages()).find(([code]) => code === errorCode)?.[1] ||
      (cause instanceof TransportError && cause.message) ||
      __('Could not connect to the meeting media service. Try again.')
    )
  }

  function applyRoute(incoming: CallRoute | undefined) {
    if (
      !incoming ||
      (route.value.call && route.value.call !== incoming.call) ||
      incoming.transport !== route.value.transport ||
      incoming.end_to_end_encrypted !== route.value.end_to_end_encrypted ||
      !incoming.call
    ) {
      throw new Error('Meeting media route changed')
    }
    const { participants } = route.value
    route.value = { participants, ...incoming, captions: incoming.captions === true }
  }

  function createEncryption() {
    const request = <Input extends object>(input: Input) => {
      const { call_id, ...params } = callParams()
      if (!call_id) throw new Error('Invalid meeting admission')
      return { ...params, call_id, ...input }
    }
    const send = () => ({ silent: true, signal: AbortSignal.timeout(8000) })
    return createCallEncryption({
      meetingId,
      participantId: () => participantId,
      snapshot: () => snapshot.value,
      server: {
        offer: (input) => apiClient.mutation(suiteApi.meet.keys.offer, request(input), send()),
        commit: (input) => apiClient.mutation(suiteApi.meet.keys.commit, request(input), send()),
        changes: (input) => apiClient.mutation(suiteApi.meet.keys.changes, request(input), send()),
      },
    })
  }

  function closeEncryption() {
    encryption.value?.close()
    encryption.value = undefined
  }

  async function prepareClient(activation: number) {
    sdk.value ??= await loadSdk()
    const finch = sdk.value
    if (disposed || activation !== epoch) return
    unsubscribe?.()
    closeEncryption()
    if (route.value.end_to_end_encrypted) {
      if (!canEncryptCalls())
        throw Object.assign(new Error('Encrypted calls need encoded transforms'), {
          code: 'encryption_unsupported',
        })
      encryption.value = createEncryption()
    }
    const callEncryption = encryption.value
    let pinnedGrant: Omit<MediaGrant, 'token'> | undefined
    const transport = route.value.transport
    const options: ConstructorParameters<typeof finch.MeetingSession>[0] = {
      ...callEncryption?.sessionOptions,
      recovery: {
        recapture: true,
        async freshGrant() {
          if (disposed || activation !== epoch || !pinnedGrant) {
            throw new finch.AuthorizationError('action_denied', 'The call has ended.')
          }
          let response: Admission
          try {
            response = await api<Admission>('renew')
          } catch (cause) {
            if (
              cause instanceof TransportError &&
              (cause.type === 'PermissionError' ||
                cause.type === 'GuestAccessDenied' ||
                (cause.details.fromServer && (cause.status === 401 || cause.status === 403)))
            ) {
              throw new finch.AuthorizationError('action_denied', 'Meeting access denied.')
            }
            throw cause
          }
          const grant = response.grant
          if (
            disposed ||
            activation !== epoch ||
            response.route?.call !== route.value.call ||
            !response.signaling_url ||
            !grant ||
            grant.protocol !== 1 ||
            grant.project !== pinnedGrant.project ||
            grant.room !== pinnedGrant.room ||
            grant.session !== pinnedGrant.session ||
            grant.incarnation !== pinnedGrant.incarnation
          ) {
            throw new finch.AuthorizationError('scope_mismatch', 'Meeting media route changed.')
          }
          applyRoute(response.route)
          return { ...grant, signaling_url: response.signaling_url }
        },
      },
    }
    if (transport !== 'direct-or-relay') {
      options.iceTransportPolicy = 'relay'
      options.turnTransport = transport === 'relay-tcp' ? 'tcp' : 'udp'
    }
    const instance = new finch.MeetingSession(options)
    client.value = instance
    snapshot.value = instance.getSnapshot()
    unsubscribe = instance.subscribe(() => {
      const next = instance.getSnapshot()
      const previous = snapshot.value
      snapshot.value =
        next.recovery === 'recovering' && previous
          ? { ...next, participants: previous.participants }
          : next
      telemetry.observeSnapshot(next)
      callEncryption?.snapshotChanged(next)
      if (state.value === 'connecting' && next.state === 'closed' && next.recovery !== 'recovering')
        callEncryption?.close()
      queueMicrotask(() => {
        if (disposed || activation !== epoch || state.value !== 'joined') return
        const latest = instance.getSnapshot()
        if (latest.state === 'joined') joinedTracks = latest.localTracks
        if (latest.state !== 'closed' || latest.recovery === 'recovering') return
        if (errorCodeOf(latest.error) === 'session_ended') return void finishEndedCall()
        telemetry.recordSessionCloseError(latest.error)
        closeCode.value = errorCodeOf(latest.error)
        state.value = 'closed'
        closeEncryption()
        error.value = describeError(latest.error)
        clearTimeout(poll)
        if (closeCode.value === 'authority_closed') {
          void (async () => {
            for (let attempt = 0; attempt < 5; attempt++) {
              if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 250))
              if (disposed || activation !== epoch || state.value !== 'closed') return
              const result = await api<CallStatus>('status').catch(() => undefined)
              if (disposed || activation !== epoch || state.value !== 'closed') return
              if (result?.status === 'attachment_replaced') {
                closeCode.value = 'attachment_replaced'
                error.value = messages().attachment_replaced
                return
              }
              if (result && result.status !== 'joined') return
            }
          })()
        }
      })
    })
    return async (response: Admission) => {
      const { signaling_url: signaling, grant } = response
      if (!signaling || !grant || grant.protocol !== 1) throw new Error('Invalid meeting grant')
      pinnedGrant = grant
      participantId = response.chat?.participantId ?? ''
      await instance.join(signaling, grant)
      if (activation === epoch) await callEncryption?.start(ENCRYPTION_WAIT_MS)
      const latest = instance.getSnapshot()
      if (callEncryption && latest.state === 'closed' && latest.recovery !== 'recovering')
        throw latest.error ?? new Error('The call closed while joining')
    }
  }

  let onAdmitted: (() => Promise<void>) | undefined
  let joinedTracks: MediaSnapshot['localTracks'] = {}

  async function finishEndedCall(status?: CallStatus) {
    clearTimeout(poll)
    const activation = ++epoch
    const wasJoined = state.value === 'joined'
    state.value = 'connecting'
    status ??= await api<CallStatus>('status').catch(() => undefined)
    await safeLeaveClient()
    if (disposed || activation !== epoch) return
    if (status?.next_call_encrypted && !route.value.end_to_end_encrypted) {
      route.value = { ...route.value, end_to_end_encrypted: true }
      if (wasJoined) onRestart(joinedTracks)
      state.value = 'preview'
      return enter({ retries: RESTART_RETRIES })
    }
    closeCode.value = 'session_ended'
    state.value = 'closed'
    error.value = messages().session_ended
  }

  async function enter(
    options: {
      name?: string
      switchHere?: boolean
      retries?: number
      onJoined?: () => Promise<void>
    } = {},
  ): Promise<void> {
    if (disposed || state.value === 'connecting') return
    clearTimeout(poll)
    const activation = ++epoch
    const previous = state.value
    state.value = 'connecting'
    telemetry.startJoin()
    pollDelay = WAITING_POLL_MS
    error.value = ''
    closeCode.value = ''
    if (options.name) guestName.value = options.name
    if (options.onJoined) onAdmitted = options.onJoined
    const switchFrom = options.switchHere ? conflict : undefined
    try {
      await routeLoaded
      if (disposed || activation !== epoch) return
      if (previous !== 'waiting') route.value = { ...route.value, call: null }
      let connect = await prepareClient(activation)
      if (!connect) return
      const entering = callParams()
      const response = await api<Admission>('enter', {
        switch_from: switchFrom,
        guest_name:
          session.status.value !== 'authenticated' && (!guestProof || previous !== 'waiting')
            ? guestName.value || undefined
            : undefined,
      })
      if (disposed || activation !== epoch) {
        const { guest_id = entering.guest_id, guest_session_token = entering.guest_session_token } =
          response
        const call_id = response.route?.call
        if (call_id) await api('leave', { ...entering, call_id, guest_id, guest_session_token })
        return
      }
      if (response.status === 'route_changed') {
        const retries = options.retries ?? (previous === 'waiting' ? 0 : JOIN_RETRIES)
        if (retries) {
          await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 500))
          if (disposed || activation !== epoch) return
          state.value = 'preview'
          return enter({ retries: retries - 1 })
        }
        reloadRoute()
        return
      }
      const encrypted = response.route?.end_to_end_encrypted
      const encryptionChanged =
        encrypted !== undefined && encrypted !== route.value.end_to_end_encrypted
      if (encryptionChanged) route.value = { ...route.value, end_to_end_encrypted: encrypted }
      applyRoute(response.route)
      if (response.guest_id && response.guest_session_token) {
        guestProof = {
          guest_id: response.guest_id,
          guest_session_token: response.guest_session_token,
        }
        sessionStorage.setItem(guestKey, JSON.stringify(guestProof))
      }
      if (response.status === 'conflict' && response.conflict) {
        conflict = response.conflict
        state.value = 'conflict'
        return
      }
      if (response.status === 'denied') {
        guestProof = undefined
        sessionStorage.removeItem(guestKey)
        closeCode.value = 'denied'
        state.value = 'closed'
        error.value = __('Your request to join was declined.')
        return
      }
      sessionStorage.setItem(storageKey, connectionId.value)
      if (response.status === 'waiting') {
        state.value = 'waiting'
        pollDelay = WAITING_POLL_MS
      } else if (response.status === 'joined') {
        if (encryptionChanged) connect = await prepareClient(activation)
        if (!connect) return
        await connect(response)
        if (disposed || activation !== epoch) return
        chatAccess.value = response.chat
        state.value = 'joined'
        telemetry.recordJoinSuccess()
        pollDelay = JOINED_POLL_MS
        void onAdmitted?.()
      } else {
        throw new Error('Invalid meeting admission')
      }
      schedulePoll(true)
    } catch (cause) {
      if (disposed || activation !== epoch) return
      telemetry.recordJoinFailure(cause)
      state.value = 'preview'
      error.value = describeError(cause)
      await safeLeaveClient()
    }
  }

  async function pollStatus(activation: number) {
    const result = await api<CallStatus>('status')
    if (disposed || activation !== epoch) return
    pollDelay = basePollDelay()
    if (result.route) applyRoute(result.route)
    if (result.status === 'approved' && state.value === 'waiting') {
      await enter()
      return
    }
    if (result.status === 'ended') return finishEndedCall(result)
    if (result.status === 'removed' || result.status === 'denied') {
      if (result.status === 'denied') {
        guestProof = undefined
        sessionStorage.removeItem(guestKey)
      }
      closeCode.value = result.status
      state.value = 'closed'
      error.value =
        result.status === 'denied' ? __('Your request to join was declined.') : messages().removed
      await safeLeaveClient()
      return
    }
    callState.value = result
    chatAccess.value = result.chat
    encryption.value?.observe(result.keys_revision)
    if (result.mute && result.mute !== muteCommand) {
      muteCommand = result.mute
      try {
        await client.value?.setSource('mic', false)
      } catch (cause) {
        muteCommand = undefined
        throw cause
      }
    }
  }

  function endHostMute() {
    if (muteCommand) sessionStorage.setItem(endedMuteKey, muteCommand)
  }

  async function refreshStatus() {
    if (disposed || (state.value !== 'joined' && state.value !== 'waiting')) return
    const activation = epoch
    try {
      await pollStatus(activation)
    } catch {}
  }

  function schedulePoll(immediate = false) {
    clearTimeout(poll)
    const activation = epoch
    poll = setTimeout(
      async () => {
        try {
          await pollStatus(activation)
        } catch {
          if (disposed || activation !== epoch) return
          pollDelay = Math.min(15000, pollDelay * 2)
        }
        if (
          !disposed &&
          activation === epoch &&
          (state.value === 'joined' || state.value === 'waiting')
        ) {
          schedulePoll()
        }
      },
      immediate ? 0 : pollDelay,
    )
  }

  async function control(action: HostAction, target?: string) {
    try {
      await api('control', { action, target })
      schedulePoll(true)
    } catch (cause) {
      error.value = describeError(cause)
    }
  }

  async function leave(ready: Promise<unknown>) {
    clearTimeout(poll)
    ++epoch
    const leaving = callParams()
    state.value = 'preview'
    callState.value = undefined
    chatAccess.value = undefined
    error.value = ''
    telemetry.reset()
    sessionStorage.removeItem(storageKey)
    sessionStorage.removeItem(endedMuteKey)
    if (session.status.value !== 'authenticated') {
      guestProof = undefined
      sessionStorage.removeItem(guestKey)
    }
    connectionId.value = randomId()
    await ready.catch(() => undefined)
    await safeLeaveClient()
    if (leaving.call_id) await api('leave', leaving)
  }

  onScopeDispose(() => {
    if (['connecting', 'waiting', 'joined'].includes(state.value))
      void leave(Promise.resolve()).catch(() => undefined)
    disposed = true
    ++epoch
    clearTimeout(poll)
    unsubscribe?.()
    telemetry.reset()
    void safeLeaveClient()
  })
  return {
    client,
    sdk,
    snapshot,
    encryption,
    state,
    error,
    closeCode,
    route,
    routeLoaded,
    callState,
    chatAccess,
    chatParams,
    guestName,
    enter,
    control,
    endHostMute,
    refreshStatus,
    leave,
    isRecovering: computed(() => snapshot.value?.recovery === 'recovering'),
    guestProof: () => guestProof ?? null,
  }
}
