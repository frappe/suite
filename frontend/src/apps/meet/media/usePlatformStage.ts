import { computed, onScopeDispose, ref, shallowReactive, watch, watchEffect, type Ref } from "vue";
import type { User } from "../composables/useCurrentUser";
import type { PinnedTile } from "../composables/useGridLayout";
import { provideMeetingStage } from "../composables/useMeetingStage";
import type { DisplayScreenShare } from "../composables/useMediaState";
import type { Participant } from "../utils/media/ParticipantManager";
import { getInitials } from "../utils/text";
import type { MediaSnapshot, PlatformSdk, PlatformSession, Source } from "./platformSdk";

export function usePlatformStage(
	snapshot: Ref<MediaSnapshot | undefined>,
	local: Ref<User>,
	createAttachment: PlatformSdk["attachTrack"],
	client: Ref<PlatformSession | undefined>,
) {
	const pinnedTiles = ref<PinnedTile[]>([]);
	const localTracks = computed(() => snapshot.value?.localTracks ?? {});
	const peers = computed(() => snapshot.value?.participants ?? []);
	const publications = computed(() => snapshot.value?.publications ?? []);
	const remoteTracks = computed(() => snapshot.value?.remoteTracks ?? []);
	const visible = ref<string[]>([]);
	const activeSpeakerIds = ref<string[]>([]);
	const participants = computed<Record<string, Participant>>(() =>
		Object.fromEntries(peers.value.filter(peer => !peer.local).map(peer => {
			const sources = publications.value.filter(item => item.connection === peer.connection);
			const name = peer.name || "Participant";
			return [peer.connection, {
				user_id: peer.connection,
				user_name: name,
				initials: getInitials(name),
				is_guest: peer.role === "guest",
				audio_enabled: sources.some(source => source.source === "mic"),
				video_enabled: sources.some(source => source.source === "camera"),
			}];
		})),
	);
	const displayScreenShares = computed<DisplayScreenShare[]>(() => {
		const shares: DisplayScreenShare[] = publications.value.flatMap(item =>
			item.source === "screen" && item.connection
				? [{ source: "remote", participantId: item.connection, consumerId: item.id, producerId: item.id, startedAt: 0 }]
				: [],
		);
		if (localTracks.value.screen && local.value.user_id) {
			shares.push({ source: "local", participantId: local.value.user_id, consumerId: "local-screen", startedAt: 0 });
		}
		return shares;
	});
	const grid = {
		pinnedTiles,
		displayScreenShares,
		pinTile(type: PinnedTile["type"], id: string) {
			if (!pinnedTiles.value.some(tile => tile.type === type && tile.id === id)) pinnedTiles.value.push({ type, id });
		},
		unpinTile(type: PinnedTile["type"], id: string) {
			pinnedTiles.value = pinnedTiles.value.filter(tile => tile.type !== type || tile.id !== id);
		},
		resetGridLayout() {
			pinnedTiles.value = [];
		},
	};

	function trackFor(id: string) {
		return remoteTracks.value.find(item => item.id === id)?.track;
	}
	function peerTrack(connection: string, source: Source) {
		const publication = publications.value.find(item => item.source === source && item.connection === connection);
		return publication && trackFor(publication.id);
	}

	const videoElements = shallowReactive(new Map<string, HTMLMediaElement>());
	const audioElements = shallowReactive(new Map<string, HTMLMediaElement>());
	const attachments = new Map<HTMLMediaElement, { track: MediaStreamTrack; detach: () => void }>();
	function setElement(
		map: Map<string, HTMLMediaElement>,
		id: string,
		element: unknown,
	) {
		if (element instanceof HTMLMediaElement) {
			if (map.get(id) !== element) map.set(id, element);
		} else {
			map.delete(id);
		}
	}
	const audioTracks = computed(() => {
		const tracks = new Map<string, MediaStreamTrack>();
		for (const peer of peers.value) {
			const track = peer.local ? localTracks.value.mic : peerTrack(peer.connection, "mic");
			if (track) tracks.set(peer.connection, track);
		}
		return tracks;
	});
	const audioStreams = computed(() => new Map(
		[...audioTracks.value].map(([id, track]) => [id, new MediaStream([track])]),
	));
	watchEffect(() => {
		const wanted = new Map<HTMLMediaElement, MediaStreamTrack>();
		for (const [id, element] of videoElements) {
			const track = id === "local-camera" ? localTracks.value.camera
				: id === "screen:local-screen" ? localTracks.value.screen
				: id.startsWith("screen:") ? trackFor(id.slice(7))
				: peerTrack(id, "camera");
			if (track) wanted.set(element, track);
		}
		for (const [id, element] of audioElements) {
			const track = audioTracks.value.get(id);
			if (track) wanted.set(element, track);
		}
		for (const [element, attached] of attachments) {
			if (wanted.get(element) === attached.track) continue;
			attached.detach();
			attachments.delete(element);
		}
		for (const [element, track] of wanted) {
			if (!attachments.has(element)) {
				attachments.set(element, { track, detach: createAttachment(element, track, () => {}) });
			}
		}
	}, { flush: "post" });

	function panelDemand() {
		const pins = pinnedTiles.value.filter(tile => tile.type === "participant").map(tile => tile.id);
		const choice = (ids: string[]) => publications.value
			.filter(item => item.source === "camera" && item.connection && ids.includes(item.connection))
			.map(item => ({ producerId: item.id, spatialLayer: 1, temporalLayer: 2 }));
		return {
			visible: choice(visible.value.filter(id => !pins.includes(id))).slice(0, snapshot.value?.visibleCameraLimit),
			pins: choice(pins),
		};
	}
	let revision = 0;
	watch(
		() => [snapshot.value?.state, JSON.stringify(panelDemand())] as const,
		([state]) => {
			if (state !== "joined") return;
			const cameras = publications.value.filter(item => item.source === "camera").length;
			// The SDK already attaches cameras within its automatic receive budget.
			// Supply explicit visibility when a room first exceeds that budget.
			if (revision === 0 && cameras <= (snapshot.value?.visibleCameraLimit ?? 0)) return;
			void client.value?.setReceiverDemand(++revision, panelDemand()).catch(() => {});
		},
		{ flush: "post" },
	);

	let audioContext: AudioContext | undefined;
	let speakerTimer: ReturnType<typeof setInterval> | undefined;
	const analysers = new Map<string, { track: MediaStreamTrack; source: MediaStreamAudioSourceNode; analyser: AnalyserNode }>();
	function startSpeakerDetection() {
		if (audioContext || !window.AudioContext) return;
		audioContext = new AudioContext();
		void audioContext.resume().catch(() => {});
		speakerTimer = setInterval(() => {
			for (const [id, item] of analysers) {
				if (audioTracks.value.get(id) === item.track) continue;
				item.source.disconnect();
				analysers.delete(id);
			}
			for (const [id, track] of audioTracks.value) {
				if (analysers.has(id) || !audioContext) continue;
				const source = audioContext.createMediaStreamSource(new MediaStream([track]));
				const analyser = audioContext.createAnalyser();
				analyser.fftSize = 256;
				source.connect(analyser);
				analysers.set(id, { track, source, analyser });
			}
			const samples = new Float32Array(256);
			const speakers = [];
			for (const [id, { analyser }] of analysers) {
				analyser.getFloatTimeDomainData(samples);
				const energy = samples.reduce((sum, sample) => sum + sample * sample, 0);
				if (energy > 0.05) speakers.push({ id, energy });
			}
			activeSpeakerIds.value = speakers.sort((left, right) => right.energy - left.energy)
				.slice(0, 3).map(({ id }) => id);
		}, 250);
	}

	provideMeetingStage({
		local,
		cameraOn: computed(() => Boolean(localTracks.value.camera)),
		micOn: computed(() => Boolean(localTracks.value.mic)),
		participants,
		activeSpeakerIds,
		grid,
		video: {
			local: (element) => setElement(videoElements, "local-camera", element),
			remote: (id, element) => setElement(videoElements, id, element),
			screen: (id, element) => setElement(videoElements, `screen:${id}`, element),
		},
		audioStream: id => audioStreams.value.get(id) ?? null,
		setVisibleParticipants(ids) { visible.value = ids; },
	});
	onScopeDispose(() => {
		for (const { detach } of attachments.values()) detach();
		clearInterval(speakerTimer);
		void audioContext?.close();
	});

	return {
		participants,
		peers,
		localTracks,
		remoteAudioIds: computed(() => peers.value.filter(peer => !peer.local && audioTracks.value.has(peer.connection)).map(peer => peer.connection)),
		setRemoteAudio: (id: string, element: unknown) => setElement(audioElements, id, element),
		startSpeakerDetection,
	};
}
