import {
  computed,
  onScopeDispose,
  ref,
  shallowReactive,
  shallowRef,
  watch,
  watchEffect,
  type Ref,
} from 'vue'

import type { User } from '../composables/useCurrentUser'
import { createGridLayout, type DisplayScreenShare } from '../composables/useGridLayout'
import { provideMeetingStage, type StageActivity } from '../composables/useMeetingStage'
import type { Participant, ParticipantPreview } from '../types'
import { getInitials } from '../utils/text'
import { givenName, type Call, type CallSnapshot, type MediaHealth } from './sdk'
import { StageRanking, type StageStanding } from './stageRanking'

const TILE_SETTLE_MS = 200
const LISTEN_SAMPLES = 8192
const VOICE_POWER = 0.0002

function playTrack(element: HTMLMediaElement, track: MediaStreamTrack) {
  const stream = new MediaStream([track])
  element.srcObject = stream
  void element.play().catch(() => {})
  return () => {
    if (element.srcObject === stream) element.srcObject = null
  }
}

function holdPicture(video: HTMLVideoElement) {
  if (!video.videoWidth) return
  const still = document.createElement('canvas')
  still.width = video.videoWidth
  still.height = video.videoHeight
  still.getContext('2d')?.drawImage(video, 0, 0)
  still.className = `${video.className} pointer-events-none absolute inset-0`
  still.style.transform = video.style.transform
  video.after(still)
  video.addEventListener('playing', () => still.remove(), { once: true })
}

export function useStage(
  snapshot: Ref<CallSnapshot | undefined>,
  local: Ref<User>,
  client: Ref<Call | undefined>,
  reportDemandError: () => void = () => {},
  waitingTracks?: Ref<Partial<Record<'mic' | 'camera', MediaStreamTrack>>>,
  activity?: StageActivity,
  avatars?: Ref<Record<string, string>>,
  expected?: Ref<ParticipantPreview[]>,
) {
  const localTracks = computed(() => ({
    mic: snapshot.value?.mic.track,
    camera: snapshot.value?.camera.track,
    screen: snapshot.value?.screen.track,
  }))
  const previewCamera = computed(() => waitingTracks?.value.camera)
  const peers = computed(() => snapshot.value?.participants ?? [])
  const remotePeers = computed(
    () => new Map(peers.value.flatMap((peer) => (peer.isLocal ? [] : [[peer.id, peer] as const]))),
  )
  const visible = ref<string[]>([])
  const pipParticipant = ref<string | null>(null)
  const activeSpeakerIds = ref<string[]>([])
  const participants = computed<Record<string, Participant>>(() => {
    const known = [...remotePeers.value.values()].map((peer) => ({
      id: peer.id,
      subject: peer.userId,
      name: givenName(peer) ?? 'Participant',
      is_guest: peer.role === 'guest',
      audio_enabled: !peer.mic.muted,
      video_enabled: peer.camera.enabled,
    }))
    const awaited = (expected?.value ?? []).map((person) => ({
      id: person.subject,
      subject: person.subject,
      name: person.full_name,
      is_guest: person.is_guest === true,
      audio_enabled: true,
      video_enabled: false,
    }))
    const keys = new Set<string>()
    return Object.fromEntries(
      (snapshot.value ? known : awaited)
        .sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0))
        .map(({ id, subject, name, ...media }) => {
          const tile_key = keys.has(subject) ? id : subject
          keys.add(subject)
          const avatar = avatars?.value[subject] ?? null
          return [
            id,
            {
              user_id: id,
              tile_key,
              user_name: name,
              avatar,
              initials: getInitials(name),
              ...media,
            },
          ]
        }),
    )
  })
  const displayScreenShares = computed<DisplayScreenShare[]>(() => {
    const shares: DisplayScreenShare[] = [...remotePeers.value.values()].flatMap((peer) =>
      peer.screen.enabled
        ? [{ source: 'remote', participantId: peer.id, consumerId: peer.id, startedAt: 0 }]
        : [],
    )
    if (localTracks.value.screen && local.value.user_id) {
      shares.push({
        source: 'local',
        participantId: local.value.user_id,
        consumerId: 'local-screen',
        startedAt: 0,
      })
    }
    return shares
  })
  const grid = createGridLayout(displayScreenShares)
  const { pinnedTiles } = grid

  const videoElements = shallowReactive(new Map<string, HTMLVideoElement>())
  interface Target {
    owner: Call | MediaStreamTrack
    id: string
    attach: () => () => void
  }
  const attachments = new Map<HTMLVideoElement, { target: Target; detach: () => void }>()
  function setElement(id: string, element: unknown) {
    if (element instanceof HTMLVideoElement) {
      if (videoElements.get(id) !== element) videoElements.set(id, element)
    } else {
      videoElements.delete(id)
    }
  }
  const tileLayers = shallowReactive(new Map<string, number | 'adaptive'>())
  const cameraTiles = new Map<Element, string>()
  function measureTile(id: string, width: number, height: number) {
    const dimension = Math.max(width, height)
    tileLayers.set(
      id,
      dimension >= 640 ? 2 : dimension >= 480 ? 1 : dimension >= 320 ? 'adaptive' : 0,
    )
  }
  const pendingTiles = new Map<string, { width: number; height: number }>()
  let settle: ReturnType<typeof setTimeout> | undefined
  function measureSettledTiles() {
    for (const [id, { width, height }] of pendingTiles) {
      if (videoElements.has(id)) measureTile(id, width, height)
    }
    pendingTiles.clear()
  }
  const tileObserver =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver((entries) => {
          for (const { target, contentRect } of entries) {
            const id = cameraTiles.get(target)
            if (id) pendingTiles.set(id, contentRect)
          }
          clearTimeout(settle)
          settle = setTimeout(measureSettledTiles, TILE_SETTLE_MS)
        })
  function setCameraTile(id: string, element: HTMLVideoElement | null) {
    const previous = videoElements.get(id)
    if (previous === element) return
    if (previous) {
      tileObserver?.unobserve(previous)
      cameraTiles.delete(previous)
    }
    const reusedFrom = element && cameraTiles.get(element)
    if (reusedFrom) {
      videoElements.delete(reusedFrom)
      tileLayers.delete(reusedFrom)
    }
    setElement(id, element)
    if (element) {
      cameraTiles.set(element, id)
      measureTile(id, element.clientWidth, element.clientHeight)
      tileObserver?.observe(element)
    } else {
      tileLayers.delete(id)
    }
  }
  const audioTracks = computed(() => {
    const tracks = new Map<string, MediaStreamTrack>()
    for (const peer of peers.value) {
      const track = peer.isLocal ? localTracks.value.mic : peer.mic.track
      if (track) tracks.set(peer.id, track)
    }
    return tracks
  })
  const audioStreams = computed(
    () => new Map([...audioTracks.value].map(([id, track]) => [id, new MediaStream([track])])),
  )
  function targetOf(id: string, element: HTMLVideoElement): Target | undefined {
    const track =
      id === 'local-camera'
        ? (localTracks.value.camera ?? previewCamera.value)
        : id === 'screen:local-screen'
          ? localTracks.value.screen
          : undefined
    if (track) return { owner: track, id, attach: () => playTrack(element, track) }
    const call = client.value
    if (!call || id === 'local-camera' || id === 'screen:local-screen') return
    const source = id.startsWith('screen:') ? 'screen' : 'camera'
    const participantId = source === 'screen' ? id.slice(7) : id
    if (!remotePeers.value.has(participantId)) return
    return { owner: call, id, attach: () => call.video.attach(element, participantId, source) }
  }
  watchEffect(
    () => {
      const wanted = new Map<HTMLVideoElement, Target>()
      for (const [id, element] of videoElements) {
        const target = targetOf(id, element)
        if (target) wanted.set(element, target)
      }
      const shown = new Set(videoElements.values())
      for (const [element, { target, detach }] of attachments) {
        const next = wanted.get(element)
        if (next?.owner === target.owner && next.id === target.id) continue
        const isLeaving = !shown.has(element) && element.isConnected
        if (isLeaving || (next && element === videoElements.get('local-camera'))) {
          holdPicture(element)
        }
        detach()
        attachments.delete(element)
      }
      for (const [element, target] of wanted) {
        if (!attachments.has(element)) attachments.set(element, { target, detach: target.attach() })
      }
    },
    { flush: 'post' },
  )

  const cameraPublications = computed(() =>
    snapshot.value?.status === 'joined'
      ? (client.value?.advanced.publications() ?? []).filter((item) => item.source === 'camera')
      : [],
  )
  function panelDemand() {
    const pins = new Set(
      pinnedTiles.value.filter((tile) => tile.type === 'participant').map((tile) => tile.id),
    )
    if (pipParticipant.value) pins.add(pipParticipant.value)
    const pinLayer = (id: string) =>
      id === pipParticipant.value || (tileLayers.get(id) ?? 2) === 2 ? 2 : 1
    const cameras = cameraPublications.value
    const visibleIds = new Set(visible.value)
    const gallery = cameras.filter(
      ({ participantId }) => visibleIds.has(participantId) && !pins.has(participantId),
    )
    return {
      visible: gallery.map(({ id, participantId }) => {
        const layer = tileLayers.get(participantId) ?? 1
        return {
          publicationId: id,
          spatialLayer: layer === 'adaptive' ? (gallery.length > 9 ? 0 : 1) : layer,
          temporalLayer: 2,
        }
      }),
      pinned: cameras.flatMap(({ id, participantId }) =>
        pins.has(participantId)
          ? [{ publicationId: id, spatialLayer: pinLayer(participantId), temporalLayer: 2 }]
          : [],
      ),
    }
  }
  let sent: ReturnType<typeof panelDemand> | undefined
  watch(
    [() => snapshot.value?.status, () => JSON.stringify(panelDemand())],
    ([status]) => {
      const instance = client.value
      if (status !== 'joined' || !instance) return
      const demand = panelDemand()
      if (!sent && !demand.visible.length && !demand.pinned.length) return
      sent = demand
      void instance.advanced.setLayerDemand(demand).catch(() => {
        if (sent === demand && client.value === instance && snapshot.value?.status === 'joined')
          reportDemandError()
      })
    },
    { flush: 'post' },
  )

  let audioContext: AudioContext | undefined
  let speakerTimer: ReturnType<typeof setInterval> | undefined
  const analysers = new Map<
    string,
    { track: MediaStreamTrack; source: MediaStreamAudioSourceNode; analyser: AnalyserNode }
  >()
  function startSpeakerDetection() {
    if (audioContext || !window.AudioContext) return
    audioContext = new AudioContext()
    void audioContext.resume().catch(() => {})
    speakerTimer = setInterval(() => {
      for (const [id, item] of analysers) {
        if (audioTracks.value.get(id) === item.track) continue
        item.source.disconnect()
        analysers.delete(id)
      }
      for (const [id, track] of audioTracks.value) {
        if (analysers.has(id) || !audioContext) continue
        const source = audioContext.createMediaStreamSource(new MediaStream([track]))
        const analyser = audioContext.createAnalyser()
        analyser.fftSize = LISTEN_SAMPLES
        source.connect(analyser)
        analysers.set(id, { track, source, analyser })
      }
      const samples = new Float32Array(LISTEN_SAMPLES)
      const speakers = []
      for (const [id, { analyser }] of analysers) {
        analyser.getFloatTimeDomainData(samples)
        const energy = samples.reduce((sum, sample) => sum + sample * sample, 0) / LISTEN_SAMPLES
        if (energy > VOICE_POWER) speakers.push({ id, energy })
      }
      activeSpeakerIds.value = speakers
        .sort((left, right) => right.energy - left.energy)
        .slice(0, 3)
        .map(({ id }) => id)
      ranking.hear(speakers.map(({ id }) => id))
    }, 250)
  }

  function activityByConnection<T>(bySubject: Record<string, T>) {
    return Object.fromEntries(
      peers.value.flatMap(({ id, userId }) =>
        userId in bySubject ? [[id, bySubject[userId]] as const] : [],
      ),
    )
  }
  const raisedHands = computed(() =>
    activity ? activityByConnection(activity.hands.raisedHands) : {},
  )
  const standings = shallowRef<StageStanding[]>([])
  const ranking = new StageRanking((next) => {
    standings.value = next
  })
  watch(
    [participants, raisedHands, () => snapshot.value?.status],
    ([members, hands, status]) => {
      if (status === 'reconnecting') return
      ranking.inventory(
        Object.values(members).map((member) => ({
          id: member.user_id,
          video: Boolean(member.video_enabled),
        })),
        hands,
      )
    },
    { immediate: true, flush: 'sync' },
  )

  const localNetworkQuality = computed(() => {
    const status = snapshot.value?.status
    if (status === 'reconnecting') return 'critical'
    if (status !== 'joined') return 'good'
    const health = client.value?.diagnostics.health() ?? []
    const isOwn = (entry: MediaHealth) => entry.participantId === local.value.user_id
    const localHealth = health.filter(isOwn)
    const remoteHealth = health.filter((entry) => !isOwn(entry))
    if (
      localHealth.some((entry) => entry.state === 'exhausted') ||
      (remoteHealth.length >= 2 && remoteHealth.every((entry) => entry.state === 'exhausted'))
    ) {
      return 'critical'
    }
    const remoteBad = remoteHealth.filter(
      (entry) => entry.state === 'recovering' || entry.state === 'exhausted',
    ).length
    if (
      localHealth.some((entry) => entry.state === 'recovering') ||
      (remoteHealth.length >= 2 && remoteBad * 2 > remoteHealth.length)
    ) {
      return 'poor'
    }
    return 'good'
  })

  provideMeetingStage({
    local,
    cameraOn: computed(() => Boolean(localTracks.value.camera ?? previewCamera.value)),
    micOn: computed(() => Boolean(localTracks.value.mic ?? waitingTracks?.value.mic)),
    participants,
    activeSpeakerIds,
    standings,
    grid,
    localNetworkQuality,
    activity: activity && {
      raisedHands,
      reactions: computed(() => activityByConnection(activity.reactions.reactions)),
    },
    video: {
      local: (element) => setElement('local-camera', element),
      remote: setCameraTile,
      screen: (id, element) => setElement(`screen:${id}`, element),
    },
    audioStream: (id) => audioStreams.value.get(id) ?? null,
    setVisibleParticipants(ids) {
      visible.value = ids
    },
    tracks: {
      localVideo: () => localTracks.value.camera ?? previewCamera.value ?? null,
      localAudio: () => localTracks.value.mic ?? waitingTracks?.value.mic ?? null,
      remoteVideo: (id) => remotePeers.value.get(id)?.camera.track ?? null,
      remoteAudio: (id) => remotePeers.value.get(id)?.mic.track ?? null,
      screenVideo: (share) =>
        share.source === 'local'
          ? (localTracks.value.screen ?? null)
          : (remotePeers.value.get(share.participantId)?.screen.track ?? null),
    },
    setPictureInPictureParticipant(id) {
      pipParticipant.value = id
    },
  })
  onScopeDispose(() => {
    tileObserver?.disconnect()
    clearTimeout(settle)
    for (const { detach } of attachments.values()) detach()
    clearInterval(speakerTimer)
    void audioContext?.close()
  })

  return {
    grid,
    participants,
    peers,
    localTracks,
    startSpeakerDetection,
  }
}
