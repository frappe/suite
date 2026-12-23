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
import type { PinnedTile } from '../composables/useGridLayout'
import type { DisplayScreenShare } from '../composables/useMediaState'
import { provideMeetingStage, type StageActivity } from '../composables/useMeetingStage'
import type { Participant } from '../utils/media/ParticipantManager'
import type { SharedStageState } from '../utils/sharedStage'
import { getInitials } from '../utils/text'
import type { MediaSnapshot, PlatformSdk, PlatformSession, Source } from './platformSdk'
import type { PreviewParticipant } from './route'
import { StageRanking } from './stageRanking'

const SPEAKER_HOLD_MS = 800

function holdPicture(video: HTMLMediaElement) {
  if (!(video instanceof HTMLVideoElement) || !video.videoWidth) return
  const still = document.createElement('canvas')
  still.width = video.videoWidth
  still.height = video.videoHeight
  still.getContext('2d')?.drawImage(video, 0, 0)
  still.className = `${video.className} pointer-events-none absolute inset-0`
  still.style.transform = video.style.transform
  video.after(still)
  video.addEventListener('playing', () => still.remove(), { once: true })
}

export function usePlatformStage(
  snapshot: Ref<MediaSnapshot | undefined>,
  local: Ref<User>,
  createAttachment: PlatformSdk['attachTrack'],
  client: Ref<PlatformSession | undefined>,
  reportDemandError: () => void = () => {},
  waitingTracks?: Ref<Partial<Record<'mic' | 'camera', MediaStreamTrack>>>,
  activity?: StageActivity,
  avatars?: Ref<Record<string, string>>,
  expected?: Ref<PreviewParticipant[]>,
) {
  const pinnedTiles = ref<PinnedTile[]>([])
  const localTracks = computed(() => snapshot.value?.localTracks ?? {})
  const previewCamera = computed(() => waitingTracks?.value.camera)
  const peers = computed(() => snapshot.value?.participants ?? [])
  const publications = computed(() => snapshot.value?.publications ?? [])
  const remoteTracks = computed(() => snapshot.value?.remoteTracks ?? [])
  const visible = ref<string[]>([])
  const pipParticipant = ref<string | null>(null)
  const activeSpeakerIds = ref<string[]>([])
  const participants = computed<Record<string, Participant>>(() => {
    const known = peers.value
      .filter((peer) => !peer.local)
      .map((peer) => {
        const sources = publications.value.filter((item) => item.connection === peer.connection)
        return {
          id: peer.connection,
          subject: peer.subject,
          name: peer.name || 'Participant',
          is_guest: peer.role === 'guest',
          audio_enabled: sources.some((source) => source.source === 'mic'),
          video_enabled: sources.some((source) => source.source === 'camera'),
        }
      })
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
    const shares: DisplayScreenShare[] = publications.value.flatMap((item) =>
      item.source === 'screen' && item.connection
        ? [
            {
              source: 'remote',
              participantId: item.connection,
              consumerId: item.id,
              producerId: item.id,
              startedAt: 0,
            },
          ]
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
  const grid = {
    pinnedTiles,
    displayScreenShares,
    pinTile(type: PinnedTile['type'], id: string) {
      if (!pinnedTiles.value.some((tile) => tile.type === type && tile.id === id))
        pinnedTiles.value.push({ type, id })
    },
    unpinTile(type: PinnedTile['type'], id: string) {
      pinnedTiles.value = pinnedTiles.value.filter((tile) => tile.type !== type || tile.id !== id)
    },
    resetGridLayout() {
      pinnedTiles.value = []
    },
  }

  function trackFor(id: string) {
    return remoteTracks.value.find((item) => item.id === id)?.track
  }
  function peerTrack(connection: string, source: Source) {
    const publication = publications.value.find(
      (item) => item.source === source && item.connection === connection,
    )
    return publication && trackFor(publication.id)
  }

  const videoElements = shallowReactive(new Map<string, HTMLMediaElement>())
  const audioElements = shallowReactive(new Map<string, HTMLMediaElement>())
  const blockedAudio = shallowReactive(new Set<HTMLMediaElement>())
  const attachments = new Map<HTMLMediaElement, { track: MediaStreamTrack; detach: () => void }>()
  function setElement(map: Map<string, HTMLMediaElement>, id: string, element: unknown) {
    if (element instanceof HTMLMediaElement) {
      if (map.get(id) !== element) map.set(id, element)
    } else {
      map.delete(id)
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
  const tileObserver =
    typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver((entries) => {
          for (const { target, contentRect } of entries) {
            const id = cameraTiles.get(target)
            if (id) measureTile(id, contentRect.width, contentRect.height)
          }
        })
  function setCameraTile(id: string, element: HTMLVideoElement | null) {
    const previous = videoElements.get(id)
    if (previous === element) return
    if (previous instanceof HTMLVideoElement) {
      tileObserver?.unobserve(previous)
      cameraTiles.delete(previous)
    }
    const reusedFrom = element && cameraTiles.get(element)
    if (reusedFrom) {
      videoElements.delete(reusedFrom)
      tileLayers.delete(reusedFrom)
    }
    setElement(videoElements, id, element)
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
      const track = peer.local ? localTracks.value.mic : peerTrack(peer.connection, 'mic')
      if (track) tracks.set(peer.connection, track)
    }
    return tracks
  })
  const audioStreams = computed(
    () => new Map([...audioTracks.value].map(([id, track]) => [id, new MediaStream([track])])),
  )
  watchEffect(
    () => {
      const wanted = new Map<HTMLMediaElement, MediaStreamTrack>()
      for (const [id, element] of videoElements) {
        const track =
          id === 'local-camera'
            ? (localTracks.value.camera ?? previewCamera.value)
            : id === 'screen:local-screen'
              ? localTracks.value.screen
              : id.startsWith('screen:')
                ? trackFor(id.slice(7))
                : peerTrack(id, 'camera')
        if (track) wanted.set(element, track)
      }
      for (const [id, element] of audioElements) {
        const track = audioTracks.value.get(id)
        if (track) wanted.set(element, track)
      }
      for (const [element, attached] of attachments) {
        const next = wanted.get(element)
        if (next === attached.track) continue
        if (next && element === videoElements.get('local-camera')) holdPicture(element)
        attached.detach()
        attachments.delete(element)
      }
      for (const [element, track] of wanted) {
        if (attachments.has(element)) continue
        let active = true
        const detach = createAttachment(
          element,
          track,
          () => {},
          element instanceof HTMLAudioElement
            ? (blocked) => {
                if (!active) return
                if (blocked) blockedAudio.add(element)
                else blockedAudio.delete(element)
              }
            : undefined,
        )
        attachments.set(element, {
          track,
          detach() {
            active = false
            blockedAudio.delete(element)
            detach()
          },
        })
      }
    },
    { flush: 'post' },
  )

  function resumeRemoteAudio() {
    for (const element of audioElements.values()) {
      const attachment = attachments.get(element)
      if (!attachment || !element.paused) continue
      void element.play().then(
        () => {
          if (attachments.get(element) === attachment) blockedAudio.delete(element)
        },
        () => {},
      )
    }
  }

  function panelDemand() {
    const pins = new Set(
      pinnedTiles.value.filter((tile) => tile.type === 'participant').map((tile) => tile.id),
    )
    if (pipParticipant.value) pins.add(pipParticipant.value)
    const cameras = publications.value.filter((item) => item.source === 'camera')
    const visibleIds = new Set(visible.value)
    const gallery = cameras
      .flatMap(({ id, connection }) =>
        connection && visibleIds.has(connection) && !pins.has(connection)
          ? [{ id, connection }]
          : [],
      )
      .slice(0, snapshot.value?.visibleCameraLimit)
    return {
      visible: gallery.map(({ id, connection }) => {
        const layer = tileLayers.get(connection) ?? 1
        return {
          producerId: id,
          spatialLayer: layer === 'adaptive' ? (gallery.length > 9 ? 0 : 1) : layer,
          temporalLayer: 2,
        }
      }),
      pins: cameras.flatMap(({ id, connection }) =>
        connection && pins.has(connection)
          ? [{ producerId: id, spatialLayer: 2, temporalLayer: 2 }]
          : [],
      ),
    }
  }
  let revision = 0
  watch(
    [
      () => snapshot.value?.state,
      () => snapshot.value?.recovery,
      () => JSON.stringify(panelDemand()),
    ],
    ([state, recovery]) => {
      const instance = client.value
      if (state !== 'joined' || recovery === 'recovering' || !instance) return
      const demand = panelDemand()
      if (!revision && !demand.visible.length && !demand.pins.length) return
      const sent = ++revision
      void instance.setReceiverDemand(sent, demand).catch(() => {
        if (
          revision === sent &&
          client.value === instance &&
          snapshot.value?.state === 'joined' &&
          snapshot.value.recovery !== 'recovering'
        ) {
          reportDemandError()
        }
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
  const heardAt = new Map<string, number>()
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
        analyser.fftSize = 256
        source.connect(analyser)
        analysers.set(id, { track, source, analyser })
      }
      const samples = new Float32Array(256)
      const speakers = []
      for (const [id, { analyser }] of analysers) {
        analyser.getFloatTimeDomainData(samples)
        const energy = samples.reduce((sum, sample) => sum + sample * sample, 0)
        if (energy > 0.05) speakers.push({ id, energy })
      }
      activeSpeakerIds.value = speakers
        .sort((left, right) => right.energy - left.energy)
        .slice(0, 3)
        .map(({ id }) => id)
      const now = Date.now()
      for (const { id } of speakers) heardAt.set(id, now)
      for (const [id, at] of heardAt) if (now - at > SPEAKER_HOLD_MS) heardAt.delete(id)
      ranking.activity([...heardAt.keys()])
    }, 250)
  }

  function activityByConnection<T>(bySubject: Record<string, T>) {
    return Object.fromEntries(
      peers.value.flatMap(({ subject, connection }) =>
        subject in bySubject ? [[connection, bySubject[subject]] as const] : [],
      ),
    )
  }
  const raisedHands = computed(() =>
    activity ? activityByConnection(activity.hands.raisedHands) : {},
  )
  const sharedStage = shallowRef<SharedStageState | null>(null)
  const ranking = new StageRanking((state) => {
    sharedStage.value = state
  })
  watch(
    [participants, raisedHands, () => snapshot.value?.recovery],
    ([members, hands, recovery]) => {
      if (recovery === 'recovering') return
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
    const current = snapshot.value
    if (!current || current.state !== 'joined') return 'good'
    if (current.recovery === 'recovering') return 'critical'
    const localIds = new Set(
      publications.value
        .filter((pub) => pub.connection === local.value.user_id)
        .map((pub) => pub.id),
    )
    const health = current.mediaHealth ?? []
    const localHealth = health.filter((entry) => localIds.has(entry.id))
    const remoteHealth = health.filter((entry) => !localIds.has(entry.id))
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
    sharedStage,
    grid,
    localNetworkQuality,
    activity: activity && {
      raisedHands,
      reactions: computed(() => activityByConnection(activity.reactions.reactions)),
    },
    video: {
      local: (element) => setElement(videoElements, 'local-camera', element),
      remote: setCameraTile,
      screen: (id, element) => setElement(videoElements, `screen:${id}`, element),
    },
    audioStream: (id) => audioStreams.value.get(id) ?? null,
    setVisibleParticipants(ids) {
      visible.value = ids
    },
    tracks: {
      localVideo: () => localTracks.value.camera ?? previewCamera.value ?? null,
      localAudio: () => localTracks.value.mic ?? waitingTracks?.value.mic ?? null,
      remoteVideo: (id) => peerTrack(id, 'camera') ?? null,
      remoteAudio: (id) => peerTrack(id, 'mic') ?? null,
      screenVideo: (share) =>
        share.source === 'local'
          ? (localTracks.value.screen ?? null)
          : ((share.consumerId ? trackFor(share.consumerId) : undefined) ??
            peerTrack(share.participantId, 'screen') ??
            null),
    },
    setPictureInPictureParticipant(id) {
      pipParticipant.value = id
    },
  })
  onScopeDispose(() => {
    tileObserver?.disconnect()
    for (const { detach } of attachments.values()) detach()
    clearInterval(speakerTimer)
    ranking.close()
    void audioContext?.close()
  })

  return {
    grid,
    participants,
    peers,
    localTracks,
    remoteAudioIds: computed(() =>
      peers.value
        .filter((peer) => !peer.local && audioTracks.value.has(peer.connection))
        .map((peer) => peer.connection),
    ),
    remoteAudioBlocked: computed(() => Boolean(blockedAudio.size)),
    resumeRemoteAudio,
    setRemoteAudio: (id: string, element: unknown) => setElement(audioElements, id, element),
    startSpeakerDetection,
  }
}
